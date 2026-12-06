# Plan: SEO Overhaul, Favicons, Sitemap, Robots.txt & Per-Plugin Static Pages

**Date:** 2026-12-06  
**Canonical Base URL:** `https://domush.github.io/antigravity-plugin-registry/`  
**Per-Plugin URL Pattern:** `/plugins/<owner>/<repo>/` (static HTML at `pages-dist/plugins/<owner>/<repo>/index.html`, with homepage cards using `<a href>` and progressive-enhancement drawer via `history.pushState`).

---

## Goal

Make every page of the Antigravity Community Plugin Registry crawlable, indexable, and rich-result-ready for Google Search and social crawlers while preserving fast client-side filtering, Ed25519 signature verification, and clean `registry-data` JSON isolation.

---

## Implementation Phases

### Phase 1: Favicons, Manifest & Social Assets (`site/`)
- Update `site/icon.svg` to declare `width="48" height="48"` (retaining `viewBox="0 0 32 32"` and identical visual artwork) to satisfy >=48px SVG/favicon dimensions.
- Generate and commit crisp raster assets derived from `site/icon.svg` artwork:
  - `site/favicon.ico` (16x16, 32x32, 48x48 multi-size ICO)
  - `site/favicon-48x48.png`
  - `site/favicon-96x96.png`
  - `site/apple-touch-icon.png` (180x180)
  - `site/icon-192.png` (192x192)
  - `site/icon-512.png` (512x512)
  - `site/og-image.png` (1200x630 social preview card)
- Add `site/site.webmanifest` referencing `icon-192.png`, `icon-512.png`, and `icon.svg`.

### Phase 2: Clean Per-Plugin URL Routing & Progressive Drawer (`site/`)
- **`site/filters.js`**:
  - Replace `?plugin=` query-param routing with clean path routing (`parsePluginPath`, `buildPluginPath`, `isValidPluginId`) for `plugins/<owner>/<repo>/`, validating `owner` and `repo` segments strictly (`^[A-Za-z0-9_.-]+$`, excluding `.` and `..`).
  - Update `parseFilterParams` and `buildFilterSearchParams` so filter query strings remain clean and free of legacy `?plugin=` aliases.
- **`site/catalog.js`**:
  - Resolve `./index.json`, `./index.json.sig`, and `plugins/<owner>/<repo>.json` against `new URL("./", import.meta.url)` when running over `http:`/`https:`, ensuring fetches still succeed when `history.pushState` updates the browser pathname to `/plugins/<owner>/<repo>/`.
- **`site/render.js`**:
  - Export `buildPluginHref(id, basePrefix)` and convert card titles, risk badges, and **Details** controls from `<button>` elements into real `<a href="...">` links (`class="card-title-link"`, `class="btn btn-details"`) whenever `id` is valid, falling back to non-link controls for invalid/malicious IDs.
- **`site/drawer.js`**:
  - Export reusable `renderInstallTab`, `renderAuditTab`, and `renderReadmeTab` (or unified section helpers) so both the interactive drawer and static page generator share one rendering implementation without duplication.
  - Update `shareUrl` to emit the canonical per-plugin path (`.../plugins/<owner>/<repo>/`) rather than `?plugin=`.
- **`site/app.js`**:
  - Hydrate clean plugin path URLs on boot and `popstate` (relative to the `import.meta.url` base path).
  - Intercept plain left-clicks on `a[data-open-plugin]` (ignoring modifier keys / middle-click) to open the slide-over drawer and call `history.pushState` to `<basePath>plugins/<owner>/<repo>/`, updating `document.title` and `<link rel="canonical">` dynamically and restoring them on drawer close.
- **`site/plugin-page.js`**:
  - Lightweight interactive script for static per-plugin pages: theme toggle, Copy CLI / Copy Link buttons with toast, and live Ed25519 signature status check.
- **`site/styles.css` & `site/drawer.css`**:
  - Style `.card-title-link`, `.btn-details` anchor states, breadcrumbs, and standalone plugin page layout while preserving existing mobile and desktop card visuals.
- **`site/index.html`**:
  - Add `<link rel="canonical">`, `<meta name="robots" content="index, follow">`, `<link rel="icon">` tags (`favicon.ico`, `favicon-48x48.png`, `favicon-96x96.png`, `icon.svg`), `<link rel="apple-touch-icon">`, `<link rel="manifest" href="./site.webmanifest">`, Open Graph tags, Twitter Card tags, and `WebSite` JSON-LD.

### Phase 3: Static Site Generator (`scripts/build-site.mjs` + `scripts/lib/seo-builder.mjs`)
- Create `scripts/lib/seo-builder.mjs` and `scripts/build-site.mjs` (registered as `"build:site"` in `package.json`) to transform an assembled `./pages-dist` directory in place:
  - Read `index.json` (if present; gracefully build homepage-only SEO files if `index.json` does not exist yet).
  - Pre-render `pages-dist/index.html` with:
    - Real counts (`#stat-total`, `#stat-low`, `#stat-ui`), `#registry-meta`, `#results-count`, category `<option>`s, and `#plugin-grid` cards sorted by default `stars` descending so crawlers immediately see all plugins and `<a href="./plugins/<owner>/<repo>/">` links.
    - Updated `CollectionPage` + `ItemList` JSON-LD.
  - Generate `pages-dist/plugins/<owner>/<repo>/index.html` for every valid plugin in `index.json` using its detail JSON (`plugins/<owner>/<repo>.json`) and shared `site/markdown.js` / `site/drawer.js` / `site/render.js` renderers:
    - Unique `<title>`, `<meta name="description">`, `<link rel="canonical">`, Open Graph & Twitter tags, `SoftwareApplication` + `BreadcrumbList` JSON-LD.
    - Full rendered README & release notes, CLI install command, release provenance, capabilities, credentials, security audit findings, and version history.
    - Path-safe validation preventing traversal outside `pages-dist/plugins/`.
  - Generate `pages-dist/sitemap.xml` (homepage + all valid per-plugin canonical URLs with `<lastmod>`).
  - Generate `pages-dist/robots.txt` (`User-agent: *`, `Allow: /`, `Sitemap: <baseUrl>sitemap.xml`).
  - Generate `pages-dist/404.html` (`<meta name="robots" content="noindex">`, clean navigation back to the registry).

### Phase 4: CI/CD Workflows, Documentation & Tests
- Update `.github/workflows/deploy-site.yml`, `.github/workflows/crawl-registry.yml`, and `.github/workflows/issue-ops-submit.yml` to run `node ./scripts/build-site.mjs ./pages-dist` after assembling `registry-data/public` and `site/` into `./pages-dist/` (keeping `registry-data` strictly JSON + signatures so `scripts/validate-output.mjs` remains intact). Ensure `deploy-site.yml` also triggers on `scripts/build-site.mjs` and `scripts/lib/seo-builder.mjs` changes, and sets up Node.js 22.
- Update `tests/site-filters.test.mjs`, `tests/site-render-drawer.test.mjs`, and add `tests/build-site.test.mjs` covering `robots.txt`, `sitemap.xml`, `404.html`, pre-rendered `index.html`, per-plugin static pages, JSON-LD/meta/canonical tags, path-traversal guards, and XSS escaping.
- Update `README.md` and `CHANGELOG.md` per repository documentation standards.

---

## Edge Cases & Guardrails
- **Missing `index.json` during early deploy:** `build-site.mjs` must still emit `robots.txt`, `sitemap.xml` (homepage), `404.html`, and canonical `index.html` without crashing.
- **Malicious / malformed plugin IDs or metadata:** Strict `REPO_ID_RE` validation and path-containment checks (`path.resolve` inside `pluginsDir`); safe escaping inside HTML attributes and JSON-LD `<script type="application/ld+json">` (`<` escaped as `\u003c` so `</script>` cannot break out).
- **Repositories ending in `.json`:** Wait — if any repo name matches `*.json`, `plugins/<owner>/<repo>.json` (file) and `plugins/<owner>/<repo>/` (directory) still do NOT collide because the detail file is `<repo>.json` while the directory is `<repo>`! (Only a repo literally named `foo.json` would have `foo.json` and `foo.json/` — no repo in the registry ends in `.json`, and we can assert no collision in `build-site.mjs`).
- **Base path portability:** `app.js` and `catalog.js` work identically at `http://localhost:8080/` and `https://domush.github.io/antigravity-plugin-registry/`.

---

## Verification Strategy
1. Run `npm test` (full Node test suite including new `tests/build-site.test.mjs` and updated `site-*` tests).
2. Run a local build test against a snapshot of `origin/registry-data:public/` + `site/` into a temporary directory (or scratch folder) and inspect generated `robots.txt`, `sitemap.xml`, `index.html`, `404.html`, and sample `plugins/<owner>/<repo>/index.html`.
3. Verify zero legacy `?plugin=` code remains and all modified files comply with the 500-line ceiling.
