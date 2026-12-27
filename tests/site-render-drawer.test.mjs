import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { capLabel } from "../site/capabilities.js";
import {
  CRITICAL_CARD_CAPABILITIES,
  clampCardPillRows,
  renderCard,
  renderPluginIcon,
  safeHttpUrl,
} from "../site/render.js";
import { makePlugin } from "./site-test-helpers.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_INDEX_PATH = path.resolve(__dirname, "../site/index.html");

function makeCardState(overrides = {}) {
  return {
    bookmarks: new Set(),
    expandedIds: new Set(),
    ...overrides,
  };
}

describe("site/render.js — URL sanitization, capability labels, icon rendering, and cards", () => {
  it("safeHttpUrl accepts http/https URLs and rejects unsafe schemes, control chars, and non-strings", () => {
    assert.equal(safeHttpUrl("https://github.com/acme/repo"), "https://github.com/acme/repo");
    assert.equal(safeHttpUrl("  http://localhost:8080/path?x=1  "), "http://localhost:8080/path?x=1");

    const invalidUrls = [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "ftp://example.com/archive.tar.gz",
      "https://example.com/a\nb",
      "https://example.com/a\x00b",
      "https://example.com/a\x7fb",
      "",
      "   \t\n  ",
      "/relative/path",
      "./local.html",
      null,
      undefined,
      123,
      {},
    ];
    for (const bad of invalidUrls) {
      assert.equal(safeHttpUrl(bad), "");
    }
  });

  it("renderPluginIcon enforces https-only image URLs (rejecting http/javascript/data) with monogram fallback", () => {
    const withHttps = renderPluginIcon(makePlugin());
    assert.match(withHttps, /^<img class="avatar" src="https:\/\/cdn\.example\.com\/icon\.png"/);
    assert.match(withHttps, /data-fallback-src="https:\/\/avatars\.githubusercontent\.com\/u\/1\?v=4"/);

    for (const badImg of [
      "http://insecure.example.com/icon.png",
      "javascript:alert(1)",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "vbscript:msgbox(1)",
      "   ",
      null,
    ]) {
      const fallbackToAvatar = renderPluginIcon(makePlugin({ iconUrl: badImg }));
      assert.match(
        fallbackToAvatar,
        /^<img class="avatar" src="https:\/\/avatars\.githubusercontent\.com\/u\/1\?v=4"/
      );
      assert.doesNotMatch(fallbackToAvatar, /data-fallback-src=/);

      const bothBad = renderPluginIcon(
        makePlugin({
          iconUrl: badImg,
          author: { login: "acme-dev", avatarUrl: badImg },
        })
      );
      assert.equal(
        bothBad,
        '<span class="avatar avatar-monogram" aria-hidden="true">SP</span>'
      );
      assert.doesNotMatch(bothBad, /<img\b/i);
    }
  });

  it("capLabel maps known capability keys, formats underscores, and coerces null/undefined", () => {
    assert.equal(capLabel("runs_shell_hooks"), "Shell Lifecycle Hooks");
    assert.equal(capLabel("runs_local_hooks"), "Local Script Hooks");
    assert.equal(CRITICAL_CARD_CAPABILITIES.has("runs_local_hooks"), false);
    assert.equal(capLabel("prompt_rules_only"), "Prompt / Rules Only");
    assert.equal(capLabel("credential_access"), "Accesses Credential Paths");
    assert.equal(capLabel("telemetry_tracking"), "Telemetry / Analytics Tracking");
    assert.equal(capLabel("custom_future_capability"), "custom future capability");
    assert.equal(capLabel(null), "");
    assert.equal(capLabel(undefined), "");
  });

  it("renderCard escapes untrusted metadata, renders SVG star & btn-details, toggles Read more/Show less, and guards malicious repoUrl", () => {
    const xssPlugin = makePlugin({
      id: 'evil/"<script>',
      name: '<img src=x onerror="alert(1)">',
      version: '1.0"<svg>',
      summary: "Safe prefix & <script>alert(1)</script> 'quoted'",
      repoUrl: "javascript:alert(1)",
      iconUrl: "javascript:alert(2)",
      author: { login: "<b onclick=alert(1)>bad</b>", avatarUrl: "http://evil.example/a.png" },
      security: { riskTier: 'high" onclick="x()', capabilities: ["runs_shell_hooks", "custom_evil_<tag>"] },
    });

    const cardHtml = renderCard(xssPlugin, makeCardState({ bookmarks: new Set([xssPlugin.id]) }));

    // Untrusted tags and quotes are escaped; no injected raw tags or unsafe hrefs.
    assert.doesNotMatch(cardHtml, /<script>|<img\b|<svg\s+onload/i);
    assert.doesNotMatch(cardHtml, /href="javascript:/i);
    assert.match(cardHtml, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
    assert.match(cardHtml, /&lt;b onclick=alert\(1\)&gt;bad&lt;\/b&gt;/);
    assert.match(cardHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(cardHtml, /Shell Lifecycle Hooks/);
    assert.doesNotMatch(cardHtml, /custom evil &lt;tag&gt;/);
    assert.equal(capLabel("custom_evil_<tag>"), "custom evil <tag>");

    // SVG star button and btn-details contract.
    assert.match(cardHtml, /class="star-btn is-saved"[\s\S]*aria-pressed="true"[\s\S]*<svg viewBox="0 0 24 24"[\s\S]*fill="currentColor"[\s\S]*<polygon points=/);
    assert.match(cardHtml, /class="btn btn-details"[\s\S]*data-open-tab="readme"[\s\S]*>\s*Details\s*<\/button>/);

    // Malicious repoUrl disables Copy CLI and replaces GitHub link with unavailable span.
    assert.match(cardHtml, /class="btn btn-secondary"[\s\S]*disabled title="CLI install command unavailable"/);
    assert.doesNotMatch(cardHtml, /data-copy=/);
    assert.match(cardHtml, /<span class="muted card-github-link">GitHub unavailable<\/span>/);

    // Full description is always rendered directly without Read more / Show less toggle.
    const longPlugin = makePlugin({ summary: "x".repeat(160) });
    const cardWithLongDesc = renderCard(longPlugin, makeCardState());
    assert.match(cardWithLongDesc, new RegExp(`<p class="card-summary">${"x".repeat(160)}</p>`));
    assert.doesNotMatch(cardWithLongDesc, /class="desc-toggle"|Read more|Show less/);

    // Author name renders as a clickable filter button separate from the title link.
    assert.match(
      cardWithLongDesc,
      /<button type="button" class="author-filter-btn" data-filter-author="acme-dev"[^>]*>acme-dev<\/button>/
    );
    const activeAuthorCard = renderCard(longPlugin, makeCardState({ author: "ACME-DEV" }));
    assert.match(
      activeAuthorCard,
      /class="author-filter-btn is-active" data-filter-author="acme-dev" aria-pressed="true"/
    );

    // Valid repoUrl enables Copy CLI, renders safe GitHub anchor, and links to per-plugin static page.
    assert.match(
      cardWithLongDesc,
      /data-copy="agy plugin install https:\/\/github\.com\/acme\/sample-plugin"/
    );
    assert.match(
      cardWithLongDesc,
      /href="https:\/\/github\.com\/acme\/sample-plugin"[\s\S]*rel="noopener noreferrer"[\s\S]*GitHub &nearr;/
    );
    assert.match(
      cardWithLongDesc,
      /class="card-title-link"\s+href="\.\/plugins\/acme\/sample-plugin\/"/
    );
    assert.match(
      cardWithLongDesc,
      /class="btn btn-details"\s+href="\.\/plugins\/acme\/sample-plugin\/"/
    );
  });

  it("renderCard shows High/Med flag counts, critical-only threat pills, npm, and API Key badges up to 6 pills", () => {
    const richPlugin = makePlugin({
      surface: { hasSidebarUi: true },
      requiresCredentials: true,
      npm: { pkg: "sample-plugin", weeklyDownloads: 420 },
      security: {
        riskTier: "high",
        findingCounts: { critical: 1, high: 2, medium: 5, low: 3 },
        capabilities: [
          "mcp_local_exec",
          "network_outbound",
          "fs_write_workspace",
          "process_spawn",
          "credential_access",
          "dynamic_code_exec",
        ],
      },
    });
    const html = renderCard(richPlugin, makeCardState());
    const badgeMatches = html.match(/class="badge(?:\s|")/g) || [];
    // Risk + 3 High + 5 Med + 2 critical threat pills + npm (capped at 6 total)
    assert.equal(badgeMatches.length, 6);
    assert.match(html, />[\s]*Risk: high[\s]*</);
    assert.match(html, />[\s]*3 High[\s]*</);
    assert.match(html, />[\s]*5 Med[\s]*</);
    assert.match(html, /Accesses Credential Paths/);
    assert.match(html, /Dynamic Code Execution/);
    assert.match(html, />npm</);
    assert.doesNotMatch(html, /Sidebar UI|Local Executable|Outbound Network Calls|Writes Workspace Files|Spawns OS Processes/);

    // Clean plugin with npm & API Key omits 0-count flag pills and non-critical capability pills
    const cleanNpmPlugin = makePlugin({
      surface: { hasSidebarUi: true },
      requiresCredentials: true,
      npm: { pkg: "clean-plugin", weeklyDownloads: 150 },
      security: {
        riskTier: "low",
        findingCounts: { critical: 0, high: 0, medium: 0, low: 2 },
        capabilities: ["prompt_rules_only"],
      },
    });
    const cleanHtml = renderCard(cleanNpmPlugin, makeCardState());
    assert.match(cleanHtml, />[\s]*Risk: low[\s]*</);
    assert.match(cleanHtml, />npm</);
    assert.match(cleanHtml, />API Key \/ OAuth</);
    assert.doesNotMatch(cleanHtml, /\bHigh\b|\bMed\b|Sidebar UI|Prompt \/ Rules Only/);

    const mockPills = [0, 0, 26, 26, 52, 52].map((top) => ({
      offsetTop: top,
      hidden: false,
      dataset: {},
    }));
    const mockRoot = {
      querySelectorAll(selector) {
        assert.equal(selector, ".card .pill-row");
        return [{ children: mockPills }];
      },
    };
    clampCardPillRows(mockRoot);
    assert.deepEqual(
      mockPills.map((p) => p.hidden),
      [false, false, false, false, true, true]
    );

    // Expanding width puts pills back on 2 rows -> un-hides clamped pills
    mockPills[4].offsetTop = 26;
    mockPills[5].offsetTop = 26;
    clampCardPillRows(mockRoot);
    assert.deepEqual(
      mockPills.map((p) => p.hidden),
      [false, false, false, false, false, false]
    );
  });
});

describe("site/index.html — structural hooks and accessibility contract", () => {
  it("exposes mobile filter toggle, filter drawer, icon.svg, and detail-drawer aria attributes", () => {
    const html = fs.readFileSync(SITE_INDEX_PATH, "utf8");

    const toggleBtnMatch = html.match(/<button\b[^>]*\bid="btn-toggle-filters"[^>]*>/);
    assert.ok(toggleBtnMatch, "Expected #btn-toggle-filters button in site/index.html");
    assert.match(toggleBtnMatch[0], /\baria-controls="filter-drawer"/);
    assert.match(toggleBtnMatch[0], /\baria-expanded="(?:true|false)"/);

    assert.match(html, /<div\b[^>]*\bid="filter-drawer"[^>]*>/);
    assert.match(html, /<option value="default">Sort: Recommended<\/option>/);
    assert.match(html, /<input type="checkbox" id="chk-npm-only" \/>/);
    assert.match(html, /href="\.\/index-v2\.json"/);
    assert.match(html, /<link\b[^>]*\brel="canonical"[^>]*>/);
    assert.match(html, /<link\b[^>]*\bhref="\.\/favicon\.ico"[^>]*>/);
    assert.match(html, /<link\b[^>]*\bhref="\.\/icon\.svg"[^>]*>/);
    assert.match(html, /<link\b[^>]*\bhref="\.\/site\.webmanifest"[^>]*>/);
    assert.match(html, /<meta\b[^>]*\bproperty="og:title"[^>]*>/);
    assert.match(html, /<script\b[^>]*\btype="application\/ld\+json"[^>]*>/);
    assert.match(html, /<img\b[^>]*\bsrc="\.\/icon\.svg"[^>]*>/);

    assert.match(html, /<button\b[^>]*\bid="stat-btn-total"[^>]*>/);
    assert.match(html, /<button\b[^>]*\bid="stat-btn-low"[^>]*\baria-pressed="false"[^>]*>/);
    assert.match(html, /<button\b[^>]*\bid="stat-btn-ui"[^>]*\baria-pressed="false"[^>]*>/);
    assert.match(html, /<button\b[^>]*\bid="stat-btn-sig"[^>]*\baria-pressed="false"[^>]*>/);
    assert.match(html, /<span id="stat-sig-label">Tamper Check<\/span>/);

    const regularHtml = renderCard(makePlugin(), makeCardState());
    assert.doesNotMatch(regularHtml, /card-official/);
    assert.doesNotMatch(regularHtml, /badge-official/);

    const officialHtml = renderCard(
      makePlugin({ id: "Domush/antigravity-community-marketplace", name: "Community Plugins" }),
      makeCardState()
    );
    assert.match(officialHtml, /class="card card-official"/);
    assert.match(officialHtml, /class="badge badge-official"/);
    assert.match(officialHtml, />Official @EverythingAntigravity plugin</);

    const domushOtherHtml = renderCard(
      makePlugin({ id: "Domush/antigravity-plugin-agent-team", name: "Autonomous Agent Team" }),
      makeCardState()
    );
    assert.doesNotMatch(domushOtherHtml, /class="card card-official"/);
    assert.match(domushOtherHtml, /class="card card-official-author"/);
    assert.match(domushOtherHtml, /class="badge badge-official"/);
    assert.match(domushOtherHtml, />Official @EverythingAntigravity plugin</);

    const detailDrawerMatch = html.match(/<aside\b[^>]*\bid="detail-drawer"[^>]*>/);
    assert.ok(detailDrawerMatch, "Expected #detail-drawer aside in site/index.html");
    assert.match(detailDrawerMatch[0], /\baria-label="[^"]+"/);

    assert.match(
      html,
      /<script\b[^>]*\basync\b[^>]*\bsrc="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-8G4WJTR906"[^>]*><\/script>/
    );
    assert.match(html, /window\.dataLayer\s*=/);
    assert.match(html, /gtag\(\s*['"]js['"]\s*,\s*new Date\(\)\s*\)/);
    assert.match(html, /gtag\(\s*['"]config['"]\s*,\s*['"]G-8G4WJTR906['"]\s*\)/);
  });
});
