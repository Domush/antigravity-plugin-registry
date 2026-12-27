# Plan: Header Layout, Clickable Stat Cards, Registry Signature UX, Ranking Algorithm & Official Plugin Highlight

**Date:** 2026-12-27

## Goals
1. Eliminate wasted horizontal and vertical space in the hero header by switching `.hero-inner` to a compact desktop side-by-side grid (`hero-copy` + `2x2` `.hero-stats` grid) with tightened vertical spacing and clean responsive fallbacks.
2. Make the `Plugins`, `Low Risk`, and `Sidebar UI` stat cards clickable filter/reset buttons synced with URL state, dropdown controls, and `aria-pressed` visual states.
3. Improve the `Registry Sig` card label, live status metadata (`keyId` and `signedAt`), dynamic tooltip, and click-to-toggle info banner so users clearly understand cryptographic Ed25519 verification of `index-v2.json`.
4. Add a dedicated telemetry/analytics/phone-home scanner (`scripts/lib/telemetry-scanner.mjs`, capability `telemetry_tracking`, scanner v1.5.0) and rebalance `site/ranking.js` (`computeDefaultScore`) to penalize finding severity counts, minified/obfuscated code (`contains_minified`), telemetry/tracking (`telemetry_tracking`), and high-risk capabilities while smoothing recency decay so `Domush/antigravity-community-marketplace` ranks well above `Yawanaika/agy-market` organically and high-risk plugins no longer dominate Recommended sorting.
5. Hardcode `Domush/antigravity-community-marketplace` as the official plugin (`OFFICIAL_PLUGIN_ID` / `isOfficialPlugin` in `site/ranking.js`), pinned first in the Recommended sort (`site/catalog.js` and `scripts/lib/seo-builder.mjs`) and visually highlighted on cards (`card-official`, `Official` badge).

## Modularity Plan (500-Line Source Ceiling)
- Create `scripts/lib/telemetry-scanner.mjs` for telemetry/tracking/phone-home detection rather than pushing `scripts/lib/scanner-passes.mjs` (486 lines) past 500 lines.
- Extract capability/risk labels and tooltips into `site/capabilities.js` (updating direct importers `site/drawer.js`, `scripts/lib/seo-templates.mjs`, and `tests/site-render-drawer.test.mjs`) so `site/render.js` stays comfortably below 500 lines.
- Keep `site/app.js` under 500 lines by keeping stat-card event wiring concise.

## Implementation Steps
1. **Scanner & Ranking**
   - Add `scripts/lib/telemetry-scanner.mjs` with `scanTelemetryAndTracking` (code-only comment stripping via `extractCodeOnlyLines`, well-known analytics/tracking hostnames, `navigator.sendBeacon`).
   - Invoke `scanTelemetryAndTracking` from `scripts/security-scanner.mjs`, bump `scannerVersion` to `"1.5.0"` in `scripts/security-scanner.mjs` and `scripts/crawl.mjs`.
   - Add `telemetry_tracking` to `PRIORITY_INDEX_CAPS` in `scripts/lib/index-builders.mjs` and `CRITICAL_CARD_CAPABILITIES` in `site/render.js`.
   - Update `site/ranking.js` with `OFFICIAL_PLUGIN_ID`, `isOfficialPlugin`, `compareDefaultRank`, and the rebalanced `computeDefaultScore` formula (stars 0..32, recency 0..22 with 120-day decay, npm 0..18, riskTier low:+20/elevated:+6/high:-16/unverified:-20, capped finding count penalties, risky capability penalties including `contains_minified` and `telemetry_tracking`).
   - Update `site/catalog.js` and `scripts/lib/seo-builder.mjs` to rank via `computeDefaultScore` (computed once per sort pass for consistency even against pre-existing cached indexes) with `isOfficialPlugin` pinned first in default/recommended sort.
2. **Capabilities & Card Highlighting**
   - Create `site/capabilities.js` with `telemetry_tracking` label/tooltip; update `site/render.js`, `site/drawer.js`, `scripts/lib/seo-templates.mjs`, and `tests/site-render-drawer.test.mjs`.
   - Update `renderCard` in `site/render.js` to add `.card-official` and `<span class="badge badge-official">Official</span>` for the official plugin.
   - Style `.card-official` and `.badge-official` in `site/drawer.css`.
3. **Header Layout, Clickable Stat Cards & Signature UX**
   - Update `site/index.html` stat cards (`stat-btn-total`, `stat-btn-low`, `stat-btn-ui`, `stat-btn-sig`) keeping `<strong id="stat-*">` markup compatible with `scripts/lib/seo-builder.mjs`.
   - Update `site/styles.css` and `site/responsive.css` for the compact side-by-side desktop hero layout (`hero-copy` + `2x2` `hero-stats`), button reset/active styles, and crisp mobile stacking.
   - Store `sigKeyId` and `sigSignedAt` in `site/catalog.js` when signature verification succeeds.
   - Update `renderStats` in `site/render.js` to display clear status text, label, and detailed dynamic tooltip for `Catalog Signature`.
   - Wire stat card click handlers (`reset`, `low-risk` toggle, `sidebar-ui` toggle, `sig-info` toggle banner) and active `aria-pressed` states in `site/app.js`.
4. **Tests & Documentation**
   - Add unit tests for telemetry/tracking detection, new ranking penalties (findings, minified/obfuscated, telemetry, real-world `community-plugins` vs `agy-market`), official plugin pinning & card highlight, clickable stat card / signature UX, and pre-rendered SEO ordering.
   - Update `README.md` and `CHANGELOG.md` concisely for end users.

## Verification Strategy
- Run `npm test` writing output to `Logs/test-results.log`.
- Validate the new ranking formula against real entries from `origin/registry-data:public/index-v2.json`.
- Build a preview dist into a temporary dir with real `origin/registry-data:public/index-v2.json` and inspect layout/interactivity.
- Verify modified source files stay under 500 lines and clean up any temporary preview outputs.
