import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSiteDist } from "../scripts/build-site.mjs";
import { normalizeSiteBaseUrl, serializeJsonLd } from "../scripts/lib/seo-builder.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_SRC_DIR = path.resolve(__dirname, "../site");

async function makeTempDist({ withIndex = true, plugins = [], details = {} } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "agy-seo-dist-"));
  await fs.cp(SITE_SRC_DIR, dir, { recursive: true });

  if (withIndex) {
    const indexDoc = {
      schemaVersion: 2,
      generatedAt: "2026-12-06T12:00:00.000Z",
      crawlerVersion: "2.0.0",
      scannerVersion: "1.2.0",
      totalPlugins: plugins.length,
      plugins,
    };
    await fs.writeFile(path.join(dir, "index-v2.json"), JSON.stringify(indexDoc), "utf8");

    for (const [id, detailDoc] of Object.entries(details)) {
      const detailPath = path.join(dir, "plugins", ...id.split("/"));
      await fs.mkdir(path.dirname(detailPath), { recursive: true });
      await fs.writeFile(`${detailPath}.json`, JSON.stringify(detailDoc), "utf8");
    }
  }

  return dir;
}

function makePluginFixture(overrides = {}) {
  return {
    id: "acme/alpha-plugin",
    name: "Alpha Plugin",
    pluginName: "alpha-plugin",
    summary: "Automates Antigravity workflows safely.",
    iconUrl: "https://raw.githubusercontent.com/acme/alpha-plugin/abcdef1234567890abcdef1234567890abcdef12/icon.png",
    author: {
      login: "acme",
      avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
      url: "https://github.com/acme",
    },
    repoUrl: "https://github.com/acme/alpha-plugin",
    license: "MIT",
    version: "1.4.2",
    minAppVersion: "2.34.0",
    release: {
      ref: "v1.4.2",
      sha: "abcdef1234567890abcdef1234567890abcdef12",
      tarballUrl: "https://api.github.com/repos/acme/alpha-plugin/tarball/abcdef1234567890abcdef1234567890abcdef12",
      contentTreeSha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      archiveBytes: 12288,
      publishedAt: "2026-12-05T08:00:00Z",
    },
    surface: { hasSidebarUi: true, uiSlots: ["aux_pane"], components: ["mcp_stdio", "skills"] },
    categories: ["developer-tools"],
    tags: ["automation", "mcp"],
    requiresCredentials: false,
    stats: { stars: 25, forks: 3, openIssues: 1, pushedAt: "2026-12-05T08:05:00Z" },
    security: {
      riskTier: "low",
      scannerVersion: "1.2.0",
      scannedAt: "2026-12-05T09:00:00Z",
      capabilities: ["prompt_rules_only"],
      findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
    },
    detailPath: "plugins/acme/alpha-plugin.json",
    ...overrides,
  };
}

describe("scripts/build-site.mjs — static SEO pages, sitemap.xml, robots.txt, and safety guards", () => {
  it("validates SITE_BASE_URL and escapes </script> breakouts in JSON-LD", () => {
    assert.equal(
      normalizeSiteBaseUrl("https://domush.github.io/antigravity-plugin-registry"),
      "https://domush.github.io/antigravity-plugin-registry/"
    );
    assert.throws(() => normalizeSiteBaseUrl("ftp://example.com/"), /must use http or https/);
    assert.throws(() => normalizeSiteBaseUrl("not a url"), /Invalid SITE_BASE_URL/);

    const serialized = serializeJsonLd({ name: '</script><script>alert(1)</script>' });
    assert.doesNotMatch(serialized, /<\/script>/i);
    assert.match(serialized, /\\u003c\/script\\u003e/);
  });

  it("handles missing index-v2.json gracefully while writing robots.txt, sitemap.xml, and 404.html", async () => {
    const distDir = await makeTempDist({ withIndex: false });
    try {
      const result = await buildSiteDist(distDir);
      assert.equal(result.pluginsCount, 0);
      assert.equal(result.pagesWritten, 0);

      const robots = await fs.readFile(path.join(distDir, "robots.txt"), "utf8");
      assert.match(robots, /User-agent: \*/);
      assert.match(robots, /Allow: \//);
      assert.match(
        robots,
        /Sitemap: https:\/\/domush\.github\.io\/antigravity-plugin-registry\/sitemap\.xml/
      );

      const sitemap = await fs.readFile(path.join(distDir, "sitemap.xml"), "utf8");
      assert.match(
        sitemap,
        /<loc>https:\/\/domush\.github\.io\/antigravity-plugin-registry\/<\/loc>/
      );

      const notFound = await fs.readFile(path.join(distDir, "404.html"), "utf8");
      assert.match(notFound, /<meta name="robots" content="noindex" \/>/);
      assert.match(notFound, /href="\/antigravity-plugin-registry\/"/);
    } finally {
      await fs.rm(distDir, { recursive: true, force: true });
    }
  });

  it("pre-renders index.html, builds per-plugin HTML pages with README/audit/JSON-LD, and populates sitemap.xml", async () => {
    const p1 = makePluginFixture({
      id: "acme/alpha-plugin",
      name: "Alpha Plugin",
      score: 40,
      requiresCredentials: true,
      npm: { pkg: "alpha-plugin", weeklyDownloads: 88 },
      security: {
        riskTier: "elevated",
        scannerVersion: "1.3.0",
        scannedAt: "2026-12-05T09:00:00Z",
        capabilities: ["runs_shell_hooks", "prompt_rules_only"],
        findingCounts: { critical: 0, high: 1, medium: 2, low: 0 },
      },
      stats: { stars: 5, forks: 0, openIssues: 0, pushedAt: "2026-12-01T00:00:00Z" },
    });
    const p2 = makePluginFixture({
      id: "beta/top-star-plugin",
      name: 'Top & <script>alert("xss")</script> Plugin',
      summary: "Top starred plugin for Antigravity.",
      iconUrl: undefined,
      categories: ["productivity"],
      score: 85,
      stats: { stars: 100, forks: 10, openIssues: 2, pushedAt: "2026-12-06T00:00:00Z" },
      detailPath: "plugins/beta/top-star-plugin.json",
    });

    const details = {
      "acme/alpha-plugin": {
        schemaVersion: 1,
        id: "acme/alpha-plugin",
        readmeMarkdown: "# Alpha Plugin\n\nComplete workflow guide.\n",
        latestReleaseNotes: "## v1.4.2\n- Added SEO test coverage.",
        credentials: { envVars: [], oauthProviders: [] },
        collisions: { slashCommands: ["/alpha"], mcpServerNames: ["alpha-mcp"] },
        securityReport: {
          riskTier: "elevated",
          capabilities: ["runs_shell_hooks", "prompt_rules_only"],
          findingCounts: { critical: 0, high: 1, medium: 2, low: 0 },
          findings: [],
        },
        history: [
          {
            version: "1.4.2",
            sha: "abcdef1234567890abcdef1234567890abcdef12",
            scannedAt: "2026-12-05T09:00:00Z",
            riskTier: "low",
            capabilities: ["prompt_rules_only"],
          },
        ],
      },
      "beta/top-star-plugin": {
        schemaVersion: 1,
        id: "beta/top-star-plugin",
        readmeMarkdown: "# Top Star\n\n<script>alert(1)</script>Safe body.",
        latestReleaseNotes: "",
        credentials: { envVars: [], oauthProviders: [] },
        collisions: { slashCommands: [], mcpServerNames: [] },
        securityReport: {
          riskTier: "elevated",
          capabilities: ["runs_shell_hooks", "prompt_rules_only"],
          findingCounts: { critical: 0, high: 1, medium: 2, low: 0 },
          findings: [],
        },
        history: [],
      },
    };

    const distDir = await makeTempDist({ withIndex: true, plugins: [p1, p2], details });
    try {
      const result = await buildSiteDist(distDir);
      assert.equal(result.pluginsCount, 2);
      assert.equal(result.pagesWritten, 2);

      const indexHtml = await fs.readFile(path.join(distDir, "index.html"), "utf8");
      assert.match(indexHtml, /Showing 2 of 2 plugins/);
      assert.match(indexHtml, /<strong id="stat-sig">Signed<\/strong>/);
      assert.match(indexHtml, /<span id="stat-sig-label">Tamper Check<\/span>/);
      assert.match(indexHtml, /href="\.\/plugins\/acme\/alpha-plugin\/"/);
      assert.match(indexHtml, /href="\.\/plugins\/beta\/top-star-plugin\/"/);
      assert.match(indexHtml, /"CollectionPage"/);
      assert.match(indexHtml, /"publisher"/);
      assert.match(indexHtml, /https:\/\/www\.youtube\.com\/@EverythingAntigravity/);
      assert.match(indexHtml, /A product of <strong>Everything Antigravity<\/strong>/);
      assert.match(indexHtml, /everything-antigravity-logo\.png/);
      const logoStat = await fs.stat(path.join(distDir, "everything-antigravity-logo.png"));
      assert.ok(logoStat.size > 0);
      // Sorted by weighted default score descending in pre-rendered HTML: beta appears before acme
      assert.ok(
        indexHtml.indexOf("plugins/beta/top-star-plugin/") <
          indexHtml.indexOf("plugins/acme/alpha-plugin/")
      );

      const alphaHtml = await fs.readFile(
        path.join(distDir, "plugins/acme/alpha-plugin/index.html"),
        "utf8"
      );
      assert.match(
        alphaHtml,
        /<link rel="canonical" href="https:\/\/domush\.github\.io\/antigravity-plugin-registry\/plugins\/acme\/alpha-plugin\/" \/>/
      );
      assert.match(alphaHtml, /<h1 class="plugin-hero-title">Alpha Plugin<\/h1>/);
      assert.match(alphaHtml, />1 High</);
      assert.match(alphaHtml, />2 Med</);
      assert.match(alphaHtml, />Shell Lifecycle Hooks</);
      assert.match(alphaHtml, />npm</);
      assert.match(alphaHtml, />API Key \/ OAuth</);
      assert.match(alphaHtml, /Complete workflow guide\./);
      assert.match(alphaHtml, /Added SEO test coverage\./);
      assert.match(alphaHtml, /"SoftwareApplication"/);
      assert.match(alphaHtml, /"BreadcrumbList"/);
      assert.match(alphaHtml, /https:\/\/www\.youtube\.com\/@EverythingAntigravity/);
      assert.match(alphaHtml, /A product of <strong>Everything Antigravity<\/strong>/);
      assert.match(alphaHtml, /\.\.\/\.\.\/\.\.\/everything-antigravity-logo\.png/);
      assert.match(alphaHtml, /<link rel="stylesheet" href="\.\.\/\.\.\/\.\.\/plugin-page\.css" \/>/);
      assert.match(alphaHtml, /<script type="module" src="\.\.\/\.\.\/\.\.\/plugin-page\.js"><\/script>/);

      const notFoundHtml = await fs.readFile(path.join(distDir, "404.html"), "utf8");
      assert.match(notFoundHtml, /https:\/\/www\.youtube\.com\/@EverythingAntigravity/);

      // Untrusted XSS title/readme payloads are escaped cleanly and fallback og-image.png is used
      const betaHtml = await fs.readFile(
        path.join(distDir, "plugins/beta/top-star-plugin/index.html"),
        "utf8"
      );
      assert.doesNotMatch(betaHtml, /<script>alert\(1\)<\/script>/i);
      assert.doesNotMatch(betaHtml, /<script>alert\("xss"\)<\/script>/i);
      assert.match(
        betaHtml,
        /property="og:image" content="https:\/\/domush\.github\.io\/antigravity-plugin-registry\/og-image\.png"/
      );

      const sitemap = await fs.readFile(path.join(distDir, "sitemap.xml"), "utf8");
      assert.match(
        sitemap,
        /<loc>https:\/\/domush\.github\.io\/antigravity-plugin-registry\/plugins\/acme\/alpha-plugin\/<\/loc>/
      );
      assert.match(
        sitemap,
        /<loc>https:\/\/domush\.github\.io\/antigravity-plugin-registry\/plugins\/beta\/top-star-plugin\/<\/loc>/
      );
      assert.match(sitemap, /<lastmod>2026-12-06T12:00:00Z<\/lastmod>/);
      assert.doesNotMatch(sitemap, /<lastmod>[^<]*\.\d+Z<\/lastmod>/);
    } finally {
      await fs.rm(distDir, { recursive: true, force: true });
    }
  });

  it("rejects invalid plugin IDs and path traversal attempts fail-fast", async () => {
    const distDir = await makeTempDist({
      withIndex: true,
      plugins: [makePluginFixture({ id: "../outside-write" })],
    });
    try {
      await assert.rejects(() => buildSiteDist(distDir), /Invalid plugin ID/);
    } finally {
      await fs.rm(distDir, { recursive: true, force: true });
    }
  });
});
