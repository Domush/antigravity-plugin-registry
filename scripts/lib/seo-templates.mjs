import { capLabel, capTooltip, riskTooltip } from "../../site/capabilities.js";
import {
  getReleaseInfo,
  renderAuditTab,
  renderInstallTab,
  renderReadmeTab,
  resolveRepoHref,
} from "../../site/drawer.js";
import { buildPluginPath, isValidPluginId } from "../../site/filters.js";
import {
  esc,
  formatDate,
  renderFlagCountBadges,
  renderPackageAndCredBadges,
  renderPluginIcon,
  safeHttpUrl,
  selectCriticalCardCapabilities,
} from "../../site/render.js";
import {
  CLIENT_PLUGIN_REPO,
  EVERYTHING_ANTIGRAVITY_YOUTUBE_URL,
  GA_MEASUREMENT_ID,
  REGISTRY_GITHUB_REPO,
  formatIsoDateOrNull,
  normalizeSiteBaseUrl,
  serializeJsonLd,
} from "./seo-builder.mjs";

function truncateMetaDescription(text, maxLen = 160) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function resolveSocialImageUrl(plugin, siteBaseUrl) {
  const defaultOg = `${siteBaseUrl}og-image.png`;
  const rawIcon = typeof plugin?.iconUrl === "string" ? plugin.iconUrl.trim() : "";
  if (rawIcon && /^https:\/\/.+\.(?:png|jpe?g|webp)(?:[?#].*)?$/i.test(rawIcon)) {
    const safe = safeHttpUrl(rawIcon);
    if (safe) return safe;
  }
  return defaultOg;
}

function buildFaviconLinksHtml(prefix) {
  return [
    `<link rel="icon" href="${esc(prefix)}favicon.ico" sizes="48x48" />`,
    `<link rel="icon" type="image/svg+xml" href="${esc(prefix)}icon.svg" />`,
    `<link rel="icon" type="image/png" sizes="48x48" href="${esc(prefix)}favicon-48x48.png" />`,
    `<link rel="icon" type="image/png" sizes="96x96" href="${esc(prefix)}favicon-96x96.png" />`,
    `<link rel="apple-touch-icon" sizes="180x180" href="${esc(prefix)}apple-touch-icon.png" />`,
    `<link rel="manifest" href="${esc(prefix)}site.webmanifest" />`,
  ].join("\n  ");
}

function buildGaHeadHtml() {
  return [
    `<!-- Google tag (gtag.js) -->`,
    `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"></script>`,
    `<script>`,
    `  window.dataLayer = window.dataLayer || [];`,
    `  function gtag(){dataLayer.push(arguments);}`,
    `  gtag('js', new Date());`,
    `  gtag('config', '${GA_MEASUREMENT_ID}');`,
    `</script>`,
  ].join("\n  ");
}

/**
 * Render a standalone, SEO-complete static HTML page for a single plugin.
 */
export function renderPluginPageHtml({ plugin, detail, siteBaseUrl }) {
  if (!isValidPluginId(plugin?.id)) {
    throw new Error(`Cannot render plugin page for invalid id "${plugin?.id}".`);
  }

  const base = normalizeSiteBaseUrl(siteBaseUrl);
  const relPluginPath = buildPluginPath(plugin.id);
  const canonicalUrl = `${base}${relPluginPath}`;
  const assetPrefix = "../../../";

  const displayName = plugin.name || plugin.pluginName || plugin.id;
  const authorLogin = plugin.author?.login || plugin.id.split("/")[0];
  const version = plugin.version || "0.0.0";
  const risk = plugin.security?.riskTier || "unverified";
  const caps = detail?.securityReport?.capabilities || plugin.security?.capabilities || [];
  const findings = detail?.securityReport?.findings || [];
  const release = getReleaseInfo(plugin, detail);
  const repoHref = resolveRepoHref(plugin, detail);
  const license = detail?.license || plugin.license || "Unknown";
  const authorUrl = safeHttpUrl(
    detail?.author?.url || plugin.author?.url || `https://github.com/${encodeURIComponent(authorLogin)}`
  );
  const scannedAt = detail?.scannedAt || plugin.security?.scannedAt;
  const cliCmd = repoHref ? `agy plugin install ${repoHref}` : "";
  const reportHref = safeHttpUrl(
    `${REGISTRY_GITHUB_REPO}/issues/new?title=${encodeURIComponent(`Report plugin: ${plugin.id}`)}` +
      `&body=${encodeURIComponent(`Plugin: ${plugin.id}\nPinned SHA: ${release.sha}\nReason:\n`)}`
  );

  const rawSummary = (plugin.summary || "").trim();
  const fallbackDesc = `${displayName} (v${version}) by ${authorLogin} — ${risk} risk Antigravity plugin with pinned commit SHA and static security audit.`;
  const metaDescription = truncateMetaDescription(rawSummary || fallbackDesc, 160);
  const pageTitle = `${displayName} by ${authorLogin} — Antigravity Plugin Registry`;
  const socialImage = resolveSocialImageUrl(plugin, base);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: displayName,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Windows, macOS, Linux",
        softwareVersion: version,
        description: rawSummary || fallbackDesc,
        url: canonicalUrl,
        dateModified:
          formatIsoDateOrNull(plugin.stats?.pushedAt) ||
          formatIsoDateOrNull(scannedAt) ||
          undefined,
        codeRepository: repoHref || undefined,
        keywords:
          Array.isArray(plugin.tags) && plugin.tags.length > 0 ? plugin.tags.join(", ") : undefined,
        author: {
          "@type": "Person",
          name: authorLogin,
          url: authorUrl || undefined,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Antigravity Plugin Registry",
            item: base,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: displayName,
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  const readmeHtml = renderReadmeTab(plugin, detail);
  const installHtml = renderInstallTab(plugin, detail, {
    cliCmd,
    clientPluginRepo: CLIENT_PLUGIN_REPO,
    caps,
  });
  const auditHtml = renderAuditTab(detail, findings);

  return `<!doctype html>
<html lang="en">

<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="description" content="${esc(metaDescription)}" />
  <meta name="robots" content="index, follow" />
  <title>${esc(pageTitle)}</title>
  <link rel="canonical" href="${esc(canonicalUrl)}" />
  ${buildFaviconLinksHtml(assetPrefix)}
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Antigravity Community Plugin Registry" />
  <meta property="og:title" content="${esc(pageTitle)}" />
  <meta property="og:description" content="${esc(metaDescription)}" />
  <meta property="og:url" content="${esc(canonicalUrl)}" />
  <meta property="og:image" content="${esc(socialImage)}" />
  <meta property="og:image:alt" content="${esc(displayName)} plugin preview" />
  <meta name="twitter:card" content="${socialImage.endsWith("og-image.png") ? "summary_large_image" : "summary"}" />
  <meta name="twitter:title" content="${esc(pageTitle)}" />
  <meta name="twitter:description" content="${esc(metaDescription)}" />
  <meta name="twitter:image" content="${esc(socialImage)}" />
  <script type="application/ld+json">
${serializeJsonLd(jsonLd)}
  </script>
  <link rel="stylesheet" href="${assetPrefix}styles.css" />
  <link rel="stylesheet" href="${assetPrefix}drawer.css" />
  <link rel="stylesheet" href="${assetPrefix}plugin-page.css" />
  <link rel="stylesheet" href="${assetPrefix}markdown.css" />
  <link rel="stylesheet" href="${assetPrefix}responsive.css" />
  ${buildGaHeadHtml()}
</head>

<body>
  <div class="site-shell">
    <header class="site-nav">
      <div class="container nav-inner">
        <a href="${assetPrefix}" class="brand" title="Back to the full Antigravity Community Plugin Registry">
          <img class="brand-icon" src="${assetPrefix}icon.svg" alt="" width="32" height="32" />
          <span class="brand-text">
            <strong class="brand-title">Community Plugin Registry</strong>
            <small id="plugin-sig-status" class="muted">Signed &amp; Audited Entry</small>
          </span>
        </a>

        <div class="nav-actions">
          <a href="${assetPrefix}" class="btn btn-ghost">All Plugins</a>
          <a href="${esc(EVERYTHING_ANTIGRAVITY_YOUTUBE_URL)}" class="btn btn-youtube"
            target="_blank" rel="noopener noreferrer"
            title="Watch 60-second plugin reviews, Antigravity 2.0 news, and how-tos on Everything Antigravity">YouTube</a>
          <a href="${esc(REGISTRY_GITHUB_REPO)}/issues/new?template=submit-plugin.yml" class="btn btn-primary"
            target="_blank" rel="noopener noreferrer">+ Submit Plugin</a>
          <a href="${esc(CLIENT_PLUGIN_REPO)}" class="btn btn-secondary"
            target="_blank" rel="noopener noreferrer">Get Sidebar Plugin</a>
          <button type="button" id="btn-theme" class="btn btn-ghost" title="Switch between light and dark color themes">
            Theme
          </button>
        </div>
      </div>
    </header>

    <section class="plugin-hero">
      <div class="container">
        <div class="plugin-hero-top-row">
          <nav class="breadcrumb muted" aria-label="Breadcrumb">
            <a href="${assetPrefix}">Plugin Registry</a>
            <span aria-hidden="true">/</span>
            <span>${esc(plugin.id)}</span>
          </nav>
          <a class="brand-product-pill" href="${esc(EVERYTHING_ANTIGRAVITY_YOUTUBE_URL)}" target="_blank"
            rel="noopener noreferrer" title="Visit the Everything Antigravity YouTube channel">
            <img src="${assetPrefix}everything-antigravity-logo.png" alt="Everything Antigravity" width="22" height="22" />
            <span>A product of <strong>Everything Antigravity</strong></span>
          </a>
        </div>

        <div class="plugin-hero-top">
          <div class="plugin-hero-identity">
            ${renderPluginIcon(plugin, { size: 40 })}
            <div>
              <h1 class="plugin-hero-title">${esc(displayName)}</h1>
              <div class="muted plugin-hero-sub">
                ${esc(plugin.id)} &middot; v${esc(version)} &middot; ${esc(license)} &middot; &#9733; ${esc(plugin.stats?.stars ?? 0)} &middot; Updated ${esc(formatDate(plugin.stats?.pushedAt))}
              </div>
            </div>
          </div>

          <div class="plugin-hero-actions">
            ${cliCmd ? `<button type="button" class="btn btn-primary" data-copy="${esc(cliCmd)}" data-copy-label="CLI install command copied">Copy CLI</button>` : ""}
            <button type="button" class="btn btn-secondary" data-copy="${esc(canonicalUrl)}" data-copy-label="Plugin link copied">Copy Link</button>
            ${repoHref ? `<a class="btn btn-secondary" href="${esc(repoHref)}" target="_blank" rel="noopener noreferrer">GitHub &nearr;</a>` : ""}
            ${reportHref ? `<a class="btn btn-danger" href="${esc(reportHref)}" target="_blank" rel="noopener noreferrer">Report</a>` : ""}
          </div>
        </div>

        ${rawSummary ? `<p class="muted plugin-hero-summary">${esc(rawSummary)}</p>` : ""}

        <div class="pill-row" style="margin-top:12px">
          <a class="badge risk-${esc(risk)}" href="#audit" title="${esc(riskTooltip(risk))}">Risk: ${esc(risk)}</a>
          ${renderFlagCountBadges(detail?.securityReport?.findingCounts || plugin.security?.findingCounts, { hashOnly: true }).join("")}
          ${selectCriticalCardCapabilities(caps).map((c) => `<span class="badge risk-high" title="${esc(capTooltip(c))}">${esc(capLabel(c))}</span>`).join("")}
          ${renderPackageAndCredBadges({ npm: detail?.npm || plugin.npm, requiresCredentials: plugin.requiresCredentials }).join("")}
        </div>

        <nav class="plugin-jump-links" aria-label="Plugin sections">
          <a class="btn btn-secondary" href="#readme">README &amp; Notes</a>
          <a class="btn btn-secondary" href="#install">Install &amp; Overview</a>
          <a class="btn btn-secondary" href="#audit">Security Audit (${findings.length})</a>
        </nav>
      </div>
    </section>

    <main class="container main-content">
      <article class="plugin-sections">
        <section id="readme" class="plugin-section-group">
          <h2 class="plugin-section-heading">README &amp; Release Notes</h2>
          ${readmeHtml}
        </section>

        <section id="install" class="plugin-section-group">
          <h2 class="plugin-section-heading">Install &amp; Provenance</h2>
          ${installHtml}
        </section>

        <section id="audit" class="plugin-section-group">
          <h2 class="plugin-section-heading">Security Audit (${findings.length})</h2>
          ${auditHtml}
        </section>
      </article>

      <div class="channel-callout channel-callout-spaced">
        <div class="channel-callout-copy">
          <img class="channel-callout-logo" src="${assetPrefix}everything-antigravity-logo.png"
            alt="Everything Antigravity logo" width="42" height="42" />
          <div>
            <strong>Watch @EverythingAntigravity on YouTube</strong>
            <span class="muted">
              Check out our channel for plain-English 60-second plugin reviews, Antigravity 2.0 news, and step-by-step how-to guides.
            </span>
          </div>
        </div>
        <a class="btn btn-youtube-cta" href="${esc(EVERYTHING_ANTIGRAVITY_YOUTUBE_URL)}" target="_blank"
          rel="noopener noreferrer">Check Out the Channel &nearr;</a>
      </div>
    </main>

    <footer class="site-footer">
      <div class="container footer-inner muted">
        <span>
          A product of <a href="${esc(EVERYTHING_ANTIGRAVITY_YOUTUBE_URL)}" target="_blank"
            rel="noopener noreferrer">Everything Antigravity</a>. Community-run registry. Not affiliated with Google. Always inspect pinned source code before installing elevated or high-risk plugins.
        </span>
        <div class="footer-links">
          <a href="${esc(EVERYTHING_ANTIGRAVITY_YOUTUBE_URL)}" target="_blank" rel="noopener noreferrer">YouTube (@EverythingAntigravity)</a>
          <a href="${assetPrefix}">Catalog Home</a>
          <a href="${assetPrefix}sitemap.xml" target="_blank" rel="noopener noreferrer">sitemap.xml</a>
          <a href="${assetPrefix}index-v2.json" target="_blank" rel="noopener noreferrer">index-v2.json</a>
          <a href="${esc(REGISTRY_GITHUB_REPO)}" target="_blank" rel="noopener noreferrer">Registry GitHub</a>
        </div>
      </div>
    </footer>
  </div>

  <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
  <script type="module" src="${assetPrefix}plugin-page.js"></script>
</body>

</html>
`;
}

/**
 * Render custom GitHub Pages 404 page using root-absolute site pathname so subpath 404s stay styled.
 */
export function renderNotFoundHtml(siteBaseUrl) {
  const base = normalizeSiteBaseUrl(siteBaseUrl);
  const basePath = new URL(base).pathname;

  return `<!doctype html>
<html lang="en">

<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="robots" content="noindex" />
  <title>Page Not Found — Antigravity Community Plugin Registry</title>
  ${buildFaviconLinksHtml(basePath)}
  <link rel="stylesheet" href="${esc(basePath)}styles.css" />
  <link rel="stylesheet" href="${esc(basePath)}drawer.css" />
  <link rel="stylesheet" href="${esc(basePath)}responsive.css" />
</head>

<body>
  <div class="site-shell">
    <header class="site-nav">
      <div class="container nav-inner">
        <a href="${esc(basePath)}" class="brand">
          <img class="brand-icon" src="${esc(basePath)}icon.svg" alt="" width="32" height="32" />
          <span class="brand-text">
            <strong class="brand-title">Community Plugin Registry</strong>
            <small class="muted">Page Not Found</small>
          </span>
        </a>
      </div>
    </header>

    <main class="container main-content">
      <div class="empty-state">
        <h1 style="margin:0 0 8px;font-size:20px;color:var(--text)">Plugin or Page Not Found</h1>
        <p class="muted" style="margin:0 0 16px">
          The requested plugin URL could not be found in the current signed registry catalog.
        </p>
        <a href="${esc(basePath)}" class="btn btn-primary">Browse All Plugins</a>
        <a href="${esc(EVERYTHING_ANTIGRAVITY_YOUTUBE_URL)}" class="btn btn-youtube-cta" target="_blank"
          rel="noopener noreferrer" style="margin-left:8px">Visit @EverythingAntigravity on YouTube &nearr;</a>
      </div>
    </main>
  </div>
</body>

</html>
`;
}
