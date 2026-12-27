import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { renderDrawerContent } from "../site/drawer.js";
import { makePlugin } from "./site-test-helpers.mjs";

describe("site/drawer.js — detail drawer rendering, null safety, and XSS/URL guards", () => {
  let hadDocument = false;
  let originalDocumentDesc;
  let hadWindow = false;
  let originalWindowDesc;
  let drawerContainer;

  beforeEach(() => {
    hadDocument = Object.prototype.hasOwnProperty.call(globalThis, "document");
    originalDocumentDesc = Object.getOwnPropertyDescriptor(globalThis, "document");
    hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
    originalWindowDesc = Object.getOwnPropertyDescriptor(globalThis, "window");

    drawerContainer = { innerHTML: "" };
    globalThis.document = {
      getElementById(id) {
        return id === "drawer-inner" ? drawerContainer : null;
      },
    };
    globalThis.window = {
      location: {
        origin: "https://registry.example.com",
        pathname: "/portal/",
      },
    };
  });

  afterEach(() => {
    if (hadDocument && originalDocumentDesc) {
      Object.defineProperty(globalThis, "document", originalDocumentDesc);
    } else {
      delete globalThis.document;
    }
    if (hadWindow && originalWindowDesc) {
      Object.defineProperty(globalThis, "window", originalWindowDesc);
    } else {
      delete globalThis.window;
    }
  });

  function makeDrawerState(plugins, drawerOverrides = {}) {
    return {
      index: { plugins },
      drawer: {
        open: true,
        pluginId: plugins[0]?.id ?? "missing/plugin",
        tab: "install",
        loading: false,
        error: null,
        detail: null,
        ...drawerOverrides,
      },
    };
  }

  it("no-ops when closed and renders Plugin Not Found with Back button when plugin is missing", () => {
    const closedState = makeDrawerState([makePlugin()], { open: false });
    renderDrawerContent(closedState, {
      registryGithubRepo: "https://github.com/acme/registry",
      clientPluginRepo: "https://github.com/acme/client",
    });
    assert.equal(drawerContainer.innerHTML, "");

    const missingState = makeDrawerState([makePlugin()], { pluginId: "does/not-exist" });
    renderDrawerContent(missingState, {
      registryGithubRepo: "https://github.com/acme/registry",
      clientPluginRepo: "https://github.com/acme/client",
    });

    assert.match(drawerContainer.innerHTML, /<button type="button" class="btn btn-secondary drawer-back" data-close-drawer[^>]*>&larr; Back<\/button>/);
    assert.match(drawerContainer.innerHTML, /<h2 class="drawer-title">Plugin Not Found<\/h2>/);
  });

  it("handles null/undefined release and history entries omitting sha without throwing", () => {
    const noReleasePlugin = makePlugin({ release: null });
    const installState = makeDrawerState([noReleasePlugin], { tab: "install" });
    renderDrawerContent(installState, {
      registryGithubRepo: "https://github.com/acme/registry",
      clientPluginRepo: "https://github.com/acme/client",
    });

    assert.match(drawerContainer.innerHTML, /class="btn btn-secondary drawer-back" data-close-drawer/);
    assert.match(drawerContainer.innerHTML, /Pinned Commit:<\/strong> <code>unavailable<\/code>/);
    assert.match(drawerContainer.innerHTML, /Tree SHA-256:<\/strong> <code>unavailable<\/code>/);
    assert.match(drawerContainer.innerHTML, /Archive download unavailable/);

    const undefReleasePlugin = makePlugin({ release: undefined });
    const auditState = makeDrawerState([undefReleasePlugin], {
      tab: "audit",
      detail: {
        securityReport: { findings: [], capabilities: ["prompt_rules_only"] },
        history: [{ version: "0.9.0", riskTier: "low", capabilities: ["prompt_rules_only"] }, null],
      },
    });
    renderDrawerContent(auditState, {
      registryGithubRepo: "https://github.com/acme/registry",
      clientPluginRepo: "https://github.com/acme/client",
    });

    assert.match(drawerContainer.innerHTML, /<strong>v0\.9\.0<\/strong> \(<code>unknown<\/code>\)/);
    assert.match(drawerContainer.innerHTML, /<strong>v0\.0\.0<\/strong> \(<code>unknown<\/code>\)/);
  });

  it("sanitizes malicious URLs and XSS payloads across install, audit, and readme tabs", () => {
    const maliciousPlugin = makePlugin({
      name: '<script>alert("name")</script>',
      repoUrl: "javascript:alert('repo')",
      iconUrl: "data:image/svg+xml,<svg onload=alert(1)>",
      author: { login: "bad", avatarUrl: "javascript:alert('avatar')" },
      release: {
        sha: "deadbeef1234",
        ref: "<img src=x>",
        contentTreeSha256: "abc",
        tarballUrl: "data:application/octet-stream,evil",
        archiveBytes: 1024,
      },
    });
    const detail = {
      securityReport: {
        capabilities: ["runs_shell_hooks"],
        findings: [
          {
            id: "SEC-001",
            severity: "high",
            layer: "static",
            message: "<script>alert('msg')</script>",
            file: "src/<evil>.js",
            line: 12,
            snippet: "eval(userInput)",
            githubBlobUrl: "javascript:alert('blob')",
          },
        ],
      },
      latestReleaseNotes: "<script>alert('notes')</script> [bad](javascript:alert(1))",
      readmeMarkdown: "# Title\n\n[Click](data:text/html,<script>1</script>) and [Safe](https://example.com)",
      history: [],
    };
    const unsafeLinks = {
      registryGithubRepo: "javascript:alert('registry')",
      clientPluginRepo: "vbscript:msgbox('client')",
    };

    // 1. Install tab
    renderDrawerContent(makeDrawerState([maliciousPlugin], { tab: "install", detail }), unsafeLinks);
    assert.doesNotMatch(drawerContainer.innerHTML, /<a\b[^>]*href="/i);
    assert.doesNotMatch(drawerContainer.innerHTML, /<script>/i);
    assert.match(drawerContainer.innerHTML, /CLI install command unavailable for this entry\./);
    assert.match(drawerContainer.innerHTML, /Archive download unavailable/);
    assert.match(drawerContainer.innerHTML, /<button type="button" class="btn btn-secondary" disabled title="Repository URL unavailable">GitHub &nearr;<\/button>/);
    assert.match(drawerContainer.innerHTML, /<button type="button" class="btn btn-danger" disabled title="Report URL unavailable">Report<\/button>/);

    // 2. Audit tab
    renderDrawerContent(makeDrawerState([maliciousPlugin], { tab: "audit", detail }), unsafeLinks);
    assert.doesNotMatch(drawerContainer.innerHTML, /<a\b[^>]*href="/i);
    assert.doesNotMatch(drawerContainer.innerHTML, /<script>/i);
    assert.match(drawerContainer.innerHTML, /&lt;script&gt;alert\(&#39;msg&#39;\)&lt;\/script&gt;/);
    assert.match(drawerContainer.innerHTML, /<button[\s\S]*disabled[\s\S]*title="GitHub source URL unavailable for this finding"[\s\S]*Inspect Line &nearr;/);

    // 3. Readme tab (also default leftmost tab)
    renderDrawerContent(makeDrawerState([maliciousPlugin], { tab: "readme", detail }), unsafeLinks);
    assert.doesNotMatch(drawerContainer.innerHTML, /<script>/i);
    assert.doesNotMatch(drawerContainer.innerHTML, /href="(?:javascript|data|vbscript):/i);
    assert.match(drawerContainer.innerHTML, /<a href="https:\/\/example\.com\/" target="_blank" rel="noopener noreferrer" class="md-link">Safe<\/a>/);
    assert.match(
      drawerContainer.innerHTML,
      /data-drawer-tab="readme"[\s\S]*README &amp; Notes[\s\S]*data-drawer-tab="install"[\s\S]*Install &amp; Overview[\s\S]*data-drawer-tab="audit"[\s\S]*Security Audit/
    );
  });

  it("renders loading and escaped error states cleanly", () => {
    renderDrawerContent(
      makeDrawerState([makePlugin()], { loading: true }),
      { registryGithubRepo: "https://github.com/acme/registry", clientPluginRepo: "" }
    );
    assert.match(drawerContainer.innerHTML, /Loading security audit report and README\.\.\./);

    renderDrawerContent(
      makeDrawerState([makePlugin()], { error: '<img src=x onerror="alert(1)">' }),
      { registryGithubRepo: "https://github.com/acme/registry", clientPluginRepo: "" }
    );
    assert.doesNotMatch(drawerContainer.innerHTML, /<img src=x/i);
    assert.match(drawerContainer.innerHTML, /<div class="alert alert-danger">&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;<\/div>/);
  });
});
