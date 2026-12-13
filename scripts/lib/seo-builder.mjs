import { buildPluginPath } from "../../site/filters.js";
import { computeDefaultScore } from "../../site/ranking.js";
import { esc, formatDate, renderCard } from "../../site/render.js";

export const DEFAULT_SITE_BASE_URL = "https://domush.github.io/antigravity-plugin-registry/";
export const REGISTRY_GITHUB_REPO = "https://github.com/Domush/antigravity-plugin-registry";
export const CLIENT_PLUGIN_REPO = "https://github.com/Domush/antigravity-community-marketplace";
export const EVERYTHING_ANTIGRAVITY_YOUTUBE_URL = "https://www.youtube.com/@EverythingAntigravity";
export const GA_MEASUREMENT_ID = "G-8G4WJTR906";

/**
 * Validate and normalize the canonical site base URL (http/https with trailing slash).
 */
export function normalizeSiteBaseUrl(rawUrl = DEFAULT_SITE_BASE_URL) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch (err) {
    throw new Error(`Invalid SITE_BASE_URL "${rawUrl}": ${err.message}`, { cause: err });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`SITE_BASE_URL must use http or https protocol, got "${parsed.protocol}".`);
  }
  if (!parsed.pathname.endsWith("/")) {
    parsed.pathname = `${parsed.pathname}/`;
  }
  parsed.search = "";
  parsed.hash = "";
  return parsed.href;
}

/**
 * Safely serialize JSON-LD for embedding inside <script type="application/ld+json">.
 */
export function serializeJsonLd(data) {
  return JSON.stringify(data, null, 2)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

export function formatIsoDateOrNull(raw) {
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function escapeXml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * Generate robots.txt pointing crawlers to sitemap.xml.
 */
export function renderRobotsTxt(siteBaseUrl) {
  const base = normalizeSiteBaseUrl(siteBaseUrl);
  return `User-agent: *\nAllow: /\n\nSitemap: ${base}sitemap.xml\n`;
}

/**
 * Generate sitemap.xml covering the homepage and every valid per-plugin page.
 */
export function renderSitemapXml(siteBaseUrl, indexDoc) {
  const base = normalizeSiteBaseUrl(siteBaseUrl);
  const generatedIso =
    formatIsoDateOrNull(indexDoc?.generatedAt) ||
    new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const plugins = Array.isArray(indexDoc?.plugins) ? indexDoc.plugins : [];

  const urls = [
    {
      loc: base,
      lastmod: generatedIso,
      changefreq: "daily",
      priority: "1.0",
    },
  ];

  for (const p of plugins) {
    const rel = buildPluginPath(p?.id);
    if (!rel) continue;
    const lastmod =
      formatIsoDateOrNull(p?.stats?.pushedAt) ||
      formatIsoDateOrNull(p?.security?.scannedAt) ||
      generatedIso;
    urls.push({
      loc: `${base}${rel}`,
      lastmod,
      changefreq: "weekly",
      priority: "0.8",
    });
  }

  const entries = urls
    .map(
      (u) =>
        `  <url>\n` +
        `    <loc>${escapeXml(u.loc)}</loc>\n` +
        `    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n` +
        `    <changefreq>${u.changefreq}</changefreq>\n` +
        `    <priority>${u.priority}</priority>\n` +
        `  </url>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

/**
 * Pre-render homepage index.html with initial catalog cards, stats, categories, and JSON-LD.
 */
export function prerenderIndexHtml(templateHtml, { siteBaseUrl, indexDoc }) {
  const base = normalizeSiteBaseUrl(siteBaseUrl);
  const plugins = Array.isArray(indexDoc?.plugins) ? [...indexDoc.plugins] : [];

  plugins.sort((a, b) => {
    const scoreA = typeof a?.score === "number" ? a.score : computeDefaultScore(a);
    const scoreB = typeof b?.score === "number" ? b.score : computeDefaultScore(b);
    return (
      scoreB - scoreA ||
      (b?.stats?.stars || 0) - (a?.stats?.stars || 0) ||
      String(a?.name || "").localeCompare(String(b?.name || ""))
    );
  });

  const total = plugins.length;
  const lowRisk = plugins.filter((p) => p?.security?.riskTier === "low").length;
  const sidebarUi = plugins.filter((p) => p?.surface?.hasSidebarUi).length;
  const metaText = indexDoc?.generatedAt
    ? `Updated ${formatDate(indexDoc.generatedAt)} · Scanner v${indexDoc.scannerVersion || "1.0.0"}`
    : "Community Registry";

  const cats = new Set();
  for (const p of plugins) {
    for (const c of p?.categories || []) cats.add(c);
  }
  const catOptionsHtml =
    `<option value="all">All Categories</option>` +
    [...cats]
      .sort()
      .map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)
      .join("");

  const emptyState = { bookmarks: new Set(), expandedIds: new Set() };
  const cardsHtml =
    total > 0
      ? plugins.map((p) => renderCard(p, emptyState, { basePrefix: "./" })).join("")
      : `<div class="empty-state">No plugins indexed yet.</div>`;

  const listItems = plugins.slice(0, 100).map((p, idx) => ({
    "@type": "ListItem",
    position: idx + 1,
    name: p.name || p.id,
    url: `${base}${buildPluginPath(p.id)}`,
  }));

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: "Antigravity Community Plugin Registry",
        url: base,
        description:
          "Browse, search, and audit community-made Google Antigravity App plugins with pinned commit SHAs and static security reports.",
        publisher: {
          "@type": "Organization",
          name: "Everything Antigravity",
          url: EVERYTHING_ANTIGRAVITY_YOUTUBE_URL,
          sameAs: [EVERYTHING_ANTIGRAVITY_YOUTUBE_URL],
        },
      },
      {
        "@type": "CollectionPage",
        name: "Antigravity Community Plugin Registry",
        url: base,
        numberOfItems: total,
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: total,
          itemListElement: listItems,
        },
      },
    ],
  };

  let html = templateHtml;
  html = html.replaceAll("https://domush.github.io/antigravity-plugin-registry/", base);

  html = html.replace(
    /<small id="registry-meta" class="muted">[^<]*<\/small>/,
    `<small id="registry-meta" class="muted">${esc(metaText)}</small>`
  );
  html = html.replace(
    /<strong(\s+id="stat-total")>[^<]*<\/strong>/,
    `<strong$1>${esc(total)}</strong>`
  );
  html = html.replace(
    /<strong(\s+id="stat-low")>[^<]*<\/strong>/,
    `<strong$1>${esc(lowRisk)}</strong>`
  );
  html = html.replace(
    /<strong(\s+id="stat-ui")>[^<]*<\/strong>/,
    `<strong$1>${esc(sidebarUi)}</strong>`
  );
  html = html.replace(
    /<strong(\s+id="stat-sig")>[^<]*<\/strong>/,
    `<strong$1>${total > 0 ? "Signed" : "&ndash;"}</strong>`
  );
  html = html.replace(
    /<span id="results-count" class="muted">[^<]*<\/span>/,
    `<span id="results-count" class="muted">Showing ${total} of ${total} plugin${total === 1 ? "" : "s"}</span>`
  );
  html = html.replace(
    /<select id="filter-category"[^>]*>[\s\S]*?<\/select>/,
    `<select id="filter-category" class="select" aria-label="Filter by category" title="Filter plugins by registry category">${catOptionsHtml}</select>`
  );
  html = html.replace(
    /<div id="plugin-grid" class="plugin-grid" aria-live="polite"><\/div>/,
    `<div id="plugin-grid" class="plugin-grid" aria-live="polite">${cardsHtml}</div>`
  );
  html = html.replace(
    /<script type="application\/ld\+json" id="registry-jsonld">[\s\S]*?<\/script>/,
    `<script type="application/ld+json" id="registry-jsonld">\n${serializeJsonLd(jsonLd)}\n  </script>`
  );

  html = html.replace(
    /<a id="link-submit-plugin" class="btn btn-primary"/,
    `<a id="link-submit-plugin" href="${esc(REGISTRY_GITHUB_REPO)}/issues/new?template=submit-plugin.yml" class="btn btn-primary"`
  );
  html = html.replace(
    /<a id="link-install-client" class="btn btn-secondary"/,
    `<a id="link-install-client" href="${esc(CLIENT_PLUGIN_REPO)}" class="btn btn-secondary"`
  );
  html = html.replace(
    /<a id="link-registry-repo" target="_blank"/,
    `<a id="link-registry-repo" href="${esc(REGISTRY_GITHUB_REPO)}" target="_blank"`
  );

  return html;
}
