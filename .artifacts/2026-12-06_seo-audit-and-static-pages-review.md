# SEO & Search Crawlability Review (`antigravity-plugin-registry`)

**Date:** 2026-12-06  
**Target Site:** `https://domush.github.io/antigravity-plugin-registry/`  
**Scope:** `site/`, `scripts/`, `.github/workflows/`

---

## Executive Summary

Google is not indexing the portal or its 542+ plugins because the site currently operates as an **empty client-side Single-Page Application (SPA)** with **query-string-only plugin deep links**, **zero crawlable internal `<a href>` links**, **no `robots.txt`**, **no `sitemap.xml`**, **incomplete favicon/manifest metadata**, and **no Open Graph / JSON-LD structured data**.

When a crawler requests `site/index.html`, it receives empty placeholder containers (`Loading catalog...`, `Loading plugins...`, `<div id="plugin-grid"></div>`), and real content only appears after JavaScript executes two sequential network fetches (`./index.json` + `./index.json.sig`) and WebCrypto Ed25519 signature verification (`site/catalog.js#L12-L96`).

---

## Concrete Findings

### 1. Missing `robots.txt` and `sitemap.xml` (Critical)
- **Files checked:** `site/`, `.github/workflows/deploy-site.yml`, `.github/workflows/crawl-registry.yml`, `.github/workflows/issue-ops-submit.yml`
- **Issue:** Neither `site/` nor the Pages assembly steps generate `robots.txt` or `sitemap.xml`. Search engines have no crawl directive or URL list covering the 542 indexed plugins.
- **Note on GitHub Pages Project URLs:** Because the site lives at `https://domush.github.io/antigravity-plugin-registry/`, `robots.txt` and `sitemap.xml` placed in `pages-dist/` are served at `/antigravity-plugin-registry/robots.txt` and `/antigravity-plugin-registry/sitemap.xml`. Submitting `sitemap.xml` in Google Search Console and linking internally from the homepage ensures full discovery.

### 2. Empty Initial HTML / Client-Side-Only Rendering (Critical)
- **File:** [site/index.html](file:///c:/GitHub/antigravity-plugin-registry/site/index.html#L36), [site/index.html](file:///c:/GitHub/antigravity-plugin-registry/site/index.html#L152-L155)
- **Issue:** `#registry-meta`, `#hero-stats`, `#results-count`, `#plugin-grid`, and `#drawer-inner` are all empty or show `"Loading..."` placeholders in the static HTML.
- **File:** [site/catalog.js](file:///c:/GitHub/antigravity-plugin-registry/site/catalog.js#L12-L96)
- **Issue:** Rendering is gated behind `fetch("./index.json")`, `fetch("./index.json.sig")`, and `crypto.subtle` Ed25519 verification. Crawlers on a render budget or without WebCrypto support see zero plugin names, summaries, or links.

### 3. No Per-Plugin Static URLs & Non-Crawlable `<button>` Cards (Critical)
- **File:** [site/render.js](file:///c:/GitHub/antigravity-plugin-registry/site/render.js#L219-L280)
- **Issue:** Plugin cards use `<button type="button" data-open-plugin="...">` for both the card title and the **Details** button. Googlebot does not click buttons to discover URLs; only `<a href="...">` anchors are followed.
- **File:** [site/drawer.js](file:///c:/GitHub/antigravity-plugin-registry/site/drawer.js#L247), [site/filters.js](file:///c:/GitHub/antigravity-plugin-registry/site/filters.js#L90)
- **Issue:** Plugins are only addressed via `?plugin=owner%2Frepo` query strings inside a slide-over drawer. There are no dedicated static HTML pages with unique `<title>`, `<meta name="description">`, `<link rel="canonical">`, rendered README HTML, or security audit content.

### 4. Favicon & Web Manifest Gaps (High)
- **File:** [site/index.html](file:///c:/GitHub/antigravity-plugin-registry/site/index.html#L11), [site/icon.svg](file:///c:/GitHub/antigravity-plugin-registry/site/icon.svg#L1)
- **Issue:** Only `<link rel="icon" type="image/svg+xml" href="./icon.svg" />` is declared, and `site/icon.svg` specifies `width="32" height="32"`. Google Search favicon guidelines recommend a square multiple of 48px (`48x48`, `96x96`, `192x192`) or SVG, plus `favicon.ico` and `apple-touch-icon.png` (`180x180`) for broad crawler/browser compatibility. There is also no `site.webmanifest` or social share image (`og-image.png`).

### 5. Missing Canonical, Open Graph, Twitter Card & JSON-LD Metadata (High)
- **File:** [site/index.html](file:///c:/GitHub/antigravity-plugin-registry/site/index.html#L4-L25)
- **Issue:** Missing `<link rel="canonical">`, `<meta name="robots" content="index, follow">`, `og:*` tags, `twitter:*` tags, and `<script type="application/ld+json">` (`WebSite` / `CollectionPage` / `ItemList` on the homepage; `SoftwareApplication` / `BreadcrumbList` on plugin pages).

### 6. Relative `./` Asset & Fetch Paths (Medium — Important for Subpath Routing)
- **File:** [site/index.html](file:///c:/GitHub/antigravity-plugin-registry/site/index.html#L11-L15), [site/catalog.js](file:///c:/GitHub/antigravity-plugin-registry/site/catalog.js#L43-L109)
- **Issue:** Assets and fetches use `./` relative paths. If clean subpath URLs (`/plugins/<owner>/<repo>/`) are used via `history.pushState` or static subpages, assets and JSON fetches must resolve relative to the site root/base rather than the current path segment.

### 7. Validation & Branch Separation Constraint (Architectural Note)
- **File:** [scripts/validate-output.mjs](file:///c:/GitHub/antigravity-plugin-registry/scripts/validate-output.mjs#L384-L398)
- **Observation:** `checkOrphanDetailFiles` enforces that `registry-data/public/plugins/` contains **only** `.json` detail files matching `index.json`. Therefore, generated `.html` pages, `sitemap.xml`, and `robots.txt` should be built exclusively into `./pages-dist/` during GitHub Pages assembly (after `validate-output.mjs` and `sign-registry.mjs` run on `registry-data/public/`), leaving the signed `registry-data` branch clean.

---

## Recommended Next Steps

1. **Generate Static SEO Pages + Sitemap + `robots.txt` at Pages Build Time (`scripts/build-site.mjs`)**:
   - Pre-render `index.html` with the initial plugin catalog, real `<a href>` links, stats, canonical URL, Open Graph/Twitter tags, and `WebSite`/`CollectionPage` JSON-LD.
   - Generate a static HTML page per plugin containing full README HTML (`site/markdown.js`), release provenance, capabilities, security audit findings, unique `<title>`/`<meta description>`/`<link rel="canonical">`, Open Graph/Twitter tags, and `SoftwareApplication` + `BreadcrumbList` JSON-LD.
   - Generate `sitemap.xml`, `robots.txt`, and `404.html` into `./pages-dist/`.
2. **Upgrade Favicons & Social Assets (`site/`)**:
   - Add `favicon.ico` (16/32/48), `favicon-48x48.png`, `favicon-96x96.png`, `apple-touch-icon.png` (180x180), `icon-192.png`, `icon-512.png`, `og-image.png` (1200x630), `site.webmanifest`, and update `site/icon.svg` sizing.
3. **Update Workflows & Tests**:
   - Wire `node ./scripts/build-site.mjs` into `.github/workflows/deploy-site.yml`, `.github/workflows/crawl-registry.yml`, and `.github/workflows/issue-ops-submit.yml` (and add `scripts/build-site.mjs` to `deploy-site.yml` push path triggers).
   - Add unit & integration tests covering static page generation, `sitemap.xml`, `robots.txt`, canonical/meta/JSON-LD tags, and XSS escaping.
