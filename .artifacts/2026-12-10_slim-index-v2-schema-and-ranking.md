# Plan: Slim `index-v2.json` Schema, Legacy v1 Update Stub, Weighted Default Ranking, npm Signals, 2-Row Card Pills & Marketplace Client Update

- **Date:** 2026-12-10
- **Status:** Proposed (Awaiting Approval)
- **Repositories Covered:**
  - `c:\GitHub\antigravity-plugin-registry` (crawler, validator, signer, static site, SEO builder)
  - `C:\GitHub\antigravity-community-marketplace` (MCP server, catalog/installer, sidecar/UI)

## Goal

Resolve the `validate-output.mjs` CI failure (`index.json` reaching 982.7 KB vs. the 950 KB / 1 MiB MCP budget cap) by introducing a slim `schemaVersion: 2` catalog (`index-v2.json`), keeping legacy `index.json` (`schemaVersion: 1`) as a signed 1-entry update prompt for outdated marketplace clients, moving heavy/detail/install fields into per-plugin `plugins/<owner>/<repo>.json` files, adding a weighted `default` sort powered by GitHub + security + npm signals, adding an `npm` availability boolean filter, expanding card pills from 3 to up to 6 clamped cleanly to 2 rows, and updating `C:\GitHub\antigravity-community-marketplace` to consume `index-v2.json` and ship all matching UI/install updates.

---

## Architecture & Schema Changes

### 1. Dual-File Index Rollout (`index.json` v1 Stub + `index-v2.json` v2 Catalog)

- **`registry-data/public/index.json` (`schemaVersion: 1`) + `index.json.sig`**
  - Preserved strictly for backward compatibility with older versions of `Domush/antigravity-community-marketplace` that hardcode fetching `index.json` and expect `schemaVersion: 1` with full v1 entry fields.
  - Contains **exactly 1 entry**: `Domush/antigravity-community-marketplace`, with:
    - `name`: `"Antigravity Community Marketplace (Update Required)"`
    - `summary`: `"Your marketplace plugin version is outdated for the v2 registry. Update to the latest release to browse all community plugins."`
    - Valid v1 `release`, `author`, `repoUrl`, `license`, `version`, `minAppVersion`, `surface`, `categories`, `tags`, `stats`, `security`, and `detailPath` fields (sourced from the crawled marketplace plugin entry, or synthesized safely from `config/client-release.json` + GitHub repo metadata if absent during isolated runs).
    - Top-level `totalPlugins: 1` and `marketplaceClient` metadata (`latestVersion`, `minSupportedVersion`, `releaseUrl`).

- **`registry-data/public/index-v2.json` (`schemaVersion: 2`) + `index-v2.json.sig`**
  - Slim catalog read by `site/` and updated versions of the marketplace client.
  - Top-level fields:
    - `schemaVersion: 2`, `generatedAt`, `crawlerVersion`, `scannerVersion`, `totalPlugins`, `marketplaceClient`, `plugins`.
  - Per-plugin `indexEntry` (listing/search/filter/sort fields only):
    - `id` (`"owner/repo"` — `repoUrl`, `detailPath`, and `author.url` are 100% derivable from `id` and `author.login`)
    - `name` (and `pluginName` **only** when `pluginName !== name`)
    - `summary` (capped at 200 chars)
    - `iconUrl` (omitted when absent)
    - `author: { login, avatarUrl? }` (`avatarUrl` omitted when `iconUrl` is present; client falls back to `https://github.com/${login}.png?size=64` if `iconUrl` fails to load; `author.url` omitted)
    - `version`
    - `surface: { hasSidebarUi, components }` (`uiSlots` moved to detail JSON)
    - `categories` (max 5), `tags` (max 10), `requiresCredentials` (boolean)
    - `stats: { stars, pushedAt }` (`forks`, `openIssues` moved to detail JSON)
    - `npm` (omitted when plugin has no verified npm package): `{ pkg, weeklyDownloads }`
    - `score` (numeric 0–100 weighted ranking score, rounded to 2 decimals)
    - `security: { riskTier, capabilities }` (`capabilities` capped to the top 6 display capabilities while preserving `"prompt_rules_only"` if present; `scannerVersion`, `scannedAt`, `findingCounts` moved to detail JSON)
  - Expected size reduction: ~750–810 bytes removed per plugin (~48–52% smaller than v1), dropping ~982.7 KB to ~470–510 KB.

### 2. Enriched Per-Plugin Detail JSON (`plugins/<owner>/<repo>.json`, `schemaVersion: 2`)

Move all install, provenance, and extended metadata into `detailDoc` so detail views, CLI/GUI installers, and static SEO pages are 100% self-contained:
- Keep existing fields: `schemaVersion: 2`, `id`, `sha`, `scannerVersion`, `scannedAt`, `manifest`, `collisions`, `credentials`, `readmeMarkdown`, `latestReleaseNotes`, `securityReport`, `history`.
- Add fields moved out of `index-v2.json`:
  - `name`, `summary`, `iconUrl`, `repoUrl`, `license`, `author` (`login`, `avatarUrl`, `url`)
  - `release`: `{ ref, sha, tarballUrl, contentTreeSha256, archiveBytes, publishedAt }`
  - `surface`: `{ hasSidebarUi, uiSlots, components }`
  - `categories`, `tags`, `requiresCredentials`
  - `stats`: `{ stars, forks, openIssues, pushedAt }`
  - `npm`: `{ pkg, weeklyDownloads, fetchedAt }` (or `null` when unavailable)
  - `securityReport.findingCounts`: `{ critical, high, medium, low }` (kept in parity with `securityReport.findings`)

---

## Implementation Phases

### Phase 1: npm Metadata Client & Weighted Ranking Module
1. **Create `scripts/lib/npm-client.mjs`:**
   - Detect candidate npm package from root `package.json` (when `private !== true` and `name` matches valid npm package regex).
   - Query `https://registry.npmjs.org/<encodedPkg>` (with timeout and non-fatal error handling) and verify ownership by checking that `repository.url` (or `homepage`) references `github.com/<owner>/<repo>` (case-insensitive) so unrelated identically named npm packages are never misattributed.
   - Query `https://api.npmjs.org/downloads/point/last-week/<encodedPkg>` to obtain `weeklyDownloads` (non-negative integer).
   - Provide a refresh helper so incremental crawls can refresh `weeklyDownloads` periodically (e.g., if `fetchedAt` is missing or > 24h old) without re-downloading GitHub tarballs when the commit `sha` hasn't changed.

2. **Create `scripts/lib/ranking.mjs`:**
   - Implement `computeDefaultScore(plugin, { nowMs = Date.now(), hasIcon = false, isTaggedRelease = false } = {})` returning a deterministic `0–100` score (rounded to 2 decimals):
     - **Diminishing-returns Stars (`0–32 pts`):** `Math.min(32, (Math.log10(stars + 1) / Math.log10(5001)) * 32)`
     - **Activity / Recency Decay (`0–30 pts`):** `30 * Math.exp(-daysSincePush / 60)` (~42-day half-life from `pushedAt` / `publishedAt`)
     - **npm Availability & Weekly Downloads (`0–18 pts`):** `+4` if verified on npm + up to `14` pts scaled by `Math.log10(weeklyDownloads + 1)` (capped near 100k/week)
     - **Security & Trust (`-15 to +12 pts`):** `low: +12`, `elevated: +4`, `high: -10`, `unverified: -15`
     - **Quality / Richness (`0–8 pts`):** `+4` for `surface.hasSidebarUi`, `+2` for custom icon, `+2` for pinned versioned release tag (`ref !== defaultBranch`)
   - Clamp final score to `[0, 100]`.

### Phase 2: Crawler, Signing & Validation Pipeline Updates
1. **Update `scripts/crawl.mjs`:**
   - Bump `CONFIG.schemaVersion = 2`.
   - Load incremental baseline from `index-v2.json` first, falling back to `index.json` only for initial v1 → v2 migration.
   - When skipping unchanged repos (`sha` & `scannerVersion` match and `detailDoc.schemaVersion === 2`), refresh npm downloads if stale, recompute `score`, and keep `index-v2.json` + `detailDoc` up to date. (If an existing `detailDoc` is `schemaVersion: 1`, re-populate or migrate it cleanly so all files reach `schemaVersion: 2`.)
   - Write slim entries to `index-v2.json` (minified single-line JSON) and enriched v2 `detailDoc` files to `plugins/<owner>/<repo>.json`.
   - Build and write the 1-entry `schemaVersion: 1` update-stub `index.json` for `Domush/antigravity-community-marketplace`.
2. **Update `scripts/sign-registry.mjs`:**
   - Sign `["index.json", "index-v2.json", "denylist.json"]` to produce `.sig` envelopes for all three.
3. **Update `scripts/lib/validators.mjs` & `scripts/validate-output.mjs`:**
   - Split validation cleanly into helper modules if needed to keep every script under the 500-line ceiling (`AGENTS.md`).
   - Validate legacy `index.json`: `schemaVersion === 1`, `plugins.length === 1`, `plugins[0].id` matches configured client repo, valid v1 fields, size `< 950 KB`.
   - Validate `index-v2.json`: `schemaVersion === 2`, size warning at `700 KB` and hard cap at `950 KB`, deterministic lexicographical sort, denylist checks, slim v2 field schema (including optional `npm` and `score`).
   - Validate `plugins/<owner>/<repo>.json`: `schemaVersion === 2`, enriched `release`, `stats`, `author`, `securityReport.findingCounts` parity with `findings`, `indexEntry.security.capabilities` subset check against `detailDoc.securityReport.capabilities`, and orphan check against `index-v2.json`.

### Phase 3: Web Portal (`site/`) & Static SEO Builder (`scripts/build-site.mjs`)
1. **Update `site/catalog.js` & `site/plugin-page.js`:**
   - Fetch and verify `index-v2.json` against `index-v2.json.sig` (fail-closed).
   - Update `filterAndSortPlugins` to support `"default"` sort (sorting by `b.score - a.score`, falling back to `stars` desc then `name`), plus `"stars"`, `"updated"`, `"risk"`, `"name"`.
   - Derive `repoUrl`, `detailPath`, and `author.url` from `id` / `author.login` when absent on slim `index-v2.json` entries.
2. **Update `site/filters.js`, `site/index.html`, `site/app.js`, and `scripts/lib/seo-builder.mjs`:**
   - Add `"default"` to `VALID_SORTS` and set `"default"` (`Sort: Recommended`) as the default sort order in `parseFilterParams`, `buildFilterSearchParams`, `site/index.html`, `site/app.js`, and `prerenderIndexHtml`.
   - Add an `npmOnly` boolean filter toggle (`id="chk-npm-only"` / `"On npm"` chip checkbox in `#filter-drawer` alongside `No API Keys`, synced via `?npm=1` in `parseFilterParams` / `buildFilterSearchParams`, counted in `getActiveFilterCount` & `hasActiveResettableFilters`, and filtering `if (state.npmOnly && !p.npm) return false;` in `site/catalog.js`).
   - Update `site/index.html` footer link from `./index.json` to `./index-v2.json` (and update `build-site.mjs` / `seo-builder.mjs` / `seo-templates.mjs` to read `index-v2.json` + enriched `detail` fields).
3. **Update `site/drawer.js` & `scripts/lib/seo-templates.mjs`:**
   - Read `release`, `repoUrl`, `license`, `minAppVersion`, `author`, `stats`, `npm`, and full `capabilities` from `detail` first with fallback to `plugin`, so drawer tabs and static plugin pages render identically with slim `index-v2.json` entries.
4. **Expand Card Pills to Up to 6, Clamped to 2 Rows (`site/render.js`, `site/drawer.css`, `site/app.js`):**
   - Increase `renderCard` capability pill cap so up to **6 total pills** are emitted (`Risk`, optional `Sidebar UI`, optional `API Key / OAuth`, plus capabilities filling up to 6 total).
   - Add CSS height/overflow guard on `.card .pill-row` and a post-render/resize DOM pass (`clampCardPillRows`) that hides pills wrapping onto a 3rd row (`offsetTop` > row-2 top + tolerance) so pills never half-clip at the bottom edge.

### Phase 4: Registry Documentation & Test Updates (`antigravity-plugin-registry`)
- Update `README.md` and `CHANGELOG.md` (user-facing, current-state, no internal symbol dumps per `AGENTS.md`).
- Update and expand tests in `tests/` (`validate-output.test.mjs`, `signing-cli.test.mjs`, `build-site.test.mjs`, `site-filters.test.mjs`, `site-render-drawer.test.mjs`) and add new unit tests for `npm-client.mjs` and `ranking.mjs`.

### Phase 5: Update Companion Marketplace Plugin (`C:\GitHub\antigravity-community-marketplace`)
1. **Catalog & Detail Hydration (`server/lib/catalog.mjs`, `server/index.mjs`):**
   - Switch `getIndex()` from `index.json` to `index-v2.json` (+ `index-v2.json.sig` verification and `index-v2.json` local cache file / ETag key).
   - Update `getPluginDetail()` / tool descriptions to reflect `index-v2.json` and derive `plugins/<owner>/<repo>.json` cleanly when `detailPath` is omitted.
2. **Server Install, Self-Update & Local Reconciliation (`server/lib/service.mjs`, `server/lib/installer.mjs`, `server/lib/self-update.mjs`, `server/lib/scanner-local.mjs`, `server/lib/release-notes.mjs`, `server/lib/service-config.mjs`, `server/lib/self-filter.mjs`):**
   - Add a `hydratePluginEntry(pluginEntry, detail)` helper so slim `index-v2.json` entries are enriched from ETag-cached `catalog.getPluginDetail(pluginEntry)` whenever full `release` (`sha`, `tarballUrl`, `contentTreeSha256`, `ref`), `repoUrl`, `license`, `minAppVersion`, or full `security.capabilities` are needed:
     - `installPlugin` & `stageSelfUpdate` fetch `detail` before calling `installPluginArtifact`.
     - `getBootstrap` & `checkUpdates` hydrate `selfEntry` (for `inspectSelfInstall`) and only locally installed plugins (via ETag-cached `getPluginDetail`) so SHA-drift update detection (`service-config.mjs`, `hasUpdateAvailable`) keeps working without storing `release` in `index-v2.json`.
     - `scanner-local.mjs`: preserve Tier 2 (`originMatch` via `.git/config` or `package.json` repository) and Tier 3 (`byPluginName` suggestions) directly from `index-v2.json`, and optionally verify Tier 1 (`contentTreeSha256`) by fetching `detail` only for Tier 3 `name_suggestion` candidates of unmatched manual installs.
     - `self-filter.mjs`: derive `repoUrl` fallback from `entry.id` (`https://github.com/${entry.id}`) so self-filtering does not depend on `entry.repoUrl` in `index-v2.json`.
3. **UI Filters, Weighted Default Sort, Drawer & 2-Row/6-Pill Cards (`ui/marketplace.html`, `ui/src/main.js`, `ui/src/helpers.js`, `ui/src/render.js`, `ui/src/drawer.js`, `ui/src/drawer-sections.js`, `ui/src/styles.css`):**
   - **`default` Sort:** Add `<option value="default">Sort: Recommended</option>` as the first/default option in `ui/marketplace.html`, set `state.sort = "default"` in `ui/src/helpers.js` / `ui/src/main.js` / `ui/src/render.js`, and sort by `(b.score ?? fallback) - (a.score ?? fallback)` in `getFilteredPlugins()`.
   - **`npm` Boolean Filter:** Add `<label class="mp-chip-check"><input type="checkbox" id="chk-npm-only" /><span>On npm</span></label>` in `#filter-drawer`, wire `state.npmOnly`, count it in `getActiveFilterCount()`, filter `if (state.npmOnly && !p.npm) return false;` in `getFilteredPlugins()`, and reset it in Clear Filters.
   - **Drawer Compatibility:** Update `ui/src/drawer.js` and `ui/src/drawer-sections.js` to read `release`, `repoUrl`, `license`, `minAppVersion`, and `sha` from `detail` first (falling back to `summary`), and update `renderPluginIcon` fallback (`https://github.com/${login}.png?size=64`) when `avatarUrl` is omitted alongside `iconUrl`.
   - **Up to 6 Pills Clamped to 2 Rows:** Update `ui/src/render.js` to emit up to **6 total pills** per card (`Risk`, `Sidebar UI`, `API Key / OAuth`, install/pending badges, and capabilities filling up to 6), add CSS 2-row `max-height` / `overflow: hidden` guard on `.mp-pill-row` in `ui/src/styles.css`, and run a post-render / debounced `resize` DOM pass (`clampCardPillRows`) hiding any pill whose `offsetTop` wraps onto a 3rd row.
   - **Build & Version Bump:** Rebuild `ui/dist/marketplace.html` (`npm run build`), bump version in `package.json` / `plugin.json` (e.g., minor bump for v2 schema support), update `CHANGELOG.md` / `README.md`, and coordinate `config/client-release.json` `minSupportedVersion` in `antigravity-plugin-registry` once the new marketplace release is published.
4. **Marketplace Tests (`C:\GitHub\antigravity-community-marketplace\tests\`):**
   - Update catalog/installer/self-update/self-filter/scanner-local/UI tests (`signing-and-catalog.test.mjs`, `client-installer.test.mjs`, `self-update.test.mjs`, `self-filter.test.mjs`, `adoption-and-migration.test.mjs`, `ui-card-actions.test.mjs`, `ui-version-direction.test.mjs`, etc.) for slim `index-v2.json` entries, detail hydration, `default` sort, `npmOnly` filter, and 6-pill clamping.

---

## Edge Cases & Compatibility Notes

1. **First Crawl Migration (`v1` → `v2`):** On the first run against existing `registry-data`, `index-v2.json` does not exist yet and `detailDoc` files are `schemaVersion: 1`. `crawl.mjs` must seed from `index.json` if `index-v2.json` is missing and upgrade/enrich `detailDoc` files to `schemaVersion: 2` automatically when `detailDoc.schemaVersion !== 2`.
2. **`TARGET_REPO` Isolated Runs:** When `TARGET_REPO` is set in `crawl-registry.yml`, `crawl.mjs` must preserve all existing `index-v2.json` entries and still write both `index-v2.json` and the 1-entry `index.json` stub cleanly.
3. **Old Marketplace Client Behavior on 1-Entry `index.json`:** Existing `v1.0.x` marketplace clients filter `Domush/antigravity-community-marketplace` out of the Browse grid via `self-filter.mjs` while using `rawIndex` + `rawIndex.marketplaceClient` in `self-update.mjs` to display a non-dismissible red **"Marketplace Update Available"** alert with 1-click **"Update Now"** (when `minSupportedVersion` is bumped past the old version). Keeping `Domush/antigravity-community-marketplace` as the single entry in `index.json` preserves 1-click self-update while preventing old clients from parsing/displaying incompatible v2 entries; clients that do not run `self-filter` see that single update card directly.
4. **Marketplace Plugin Absent or Denied:** If `Domush/antigravity-community-marketplace` is temporarily absent from crawled plugins, `crawl.mjs` synthesizes a valid 1-entry `index.json` stub from `config/client-release.json` + `marketplaceClient` so legacy clients never receive an empty or invalid `index.json`.
5. **npm False Positives & Rate Limits:** Only attribute npm download stats when `package.json` `private !== true` AND the npm registry entry's repository/homepage links back to the same GitHub `owner/repo`. Transient npm API failures log warnings and fall back gracefully without failing the crawl.
6. **File Size Ceiling (`AGENTS.md`):** Ensure modified/new scripts across both repositories remain under 500 lines by extracting focused helpers (`npm-client.mjs`, `ranking.mjs`, validator helpers).
7. **Deployment Order:** Deploy `antigravity-plugin-registry` changes first (while keeping `config/client-release.json` `minSupportedVersion` unchanged briefly if desired, or bumping it as soon as the new `antigravity-community-marketplace` release tag is live on GitHub) so `index-v2.json` exists before the new marketplace client ships.

---

## Verification Strategy

1. **Registry Tests (`c:\GitHub\antigravity-plugin-registry`):**
   - Run `npm test` covering `npm-client.mjs`, `ranking.mjs`, `crawl` schema output, `sign-registry.mjs` (`index.json` + `index-v2.json` + `denylist.json`), `validate-output.mjs` (valid v1 stub + valid v2 catalog + negative-path failures for >1 v1 entries or >950 KB `index-v2.json`), `build-site.mjs`, `site/filters.js` (including `default` sort and `npm=1` filter), `site/render.js`, and `site/drawer.js`.
   - Run `node ./scripts/validate-output.mjs <fixtureDir>` and `node ./scripts/build-site.mjs <distDir>`.
2. **Marketplace Plugin Tests & Bundle (`C:\GitHub\antigravity-community-marketplace`):**
   - Run `npm test` and `npm run build` (Vite bundle for `ui/dist/marketplace.html`), verifying all catalog, installer, self-update, local scanner, and UI tests pass with zero warnings.
3. **Static Audit Gate (`AGENTS.md`):**
   - Run the static audit gate in each repo for all modified/added files and verify <500 lines per source file and zero stubs.
