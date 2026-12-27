# Summary: Header Layout, Clickable Stat Cards, Registry Signature UX, Ranking Algorithm & Official Plugin Highlight

**Date:** 2026-12-27
**Version:** `2.0.13` (scanner `1.5.0`)

## Files Created
- `scripts/lib/telemetry-scanner.mjs` — Static detector (`scanTelemetryAndTracking`) identifying third-party analytics, tracking, and telemetry endpoints (Google Analytics, Google Tag Manager, DoubleClick/Google Ads, Mixpanel, Segment, Amplitude, PostHog, Hotjar, Plausible, Clarity, FullStory, Heap, LogRocket, Datadog RUM, Sentry ingest, Facebook Pixel, Umami, Matomo Cloud) plus non-loopback `navigator.sendBeacon()` calls, while ignoring comments and relative/loopback beacons.
- `site/capabilities.js` — Extracted capability labels, tooltips, and risk tooltips (adding `telemetry_tracking`) so `site/render.js` stays well under the 500-line ceiling without re-export aliases.
- `site/hero-stats.js` — Hero stat rendering (`renderStats`), signature explanation builder (`buildSigSummary`), alert rendering (`renderAlertsHtml`), pressed/reset state syncing (`syncStatCardStates`), and stat-card click bindings (`bindHeroStatEvents`), eliminating circular imports and keeping `site/app.js` under 500 lines.
- `tests/telemetry-scanner.test.mjs` — Unit and integration tests for telemetry/tracking detection and `scanPluginSecurity` risk promotion.
- `.artifacts/2026-12-27_header-ranking-and-official-plugin.md` — Implementation plan artifact.

## Files Modified
- `site/index.html` — Converted hero stat boxes into accessible buttons (`stat-btn-total`, `stat-btn-low`, `stat-btn-ui`, `stat-btn-sig`) with `<span id="stat-sig-label">Tamper Check</span>` and descriptive tooltips.
- `site/styles.css` — Switched `.hero-inner` to a compact desktop two-column grid (`minmax(0, 1fr) auto`) paired with a `2x2` `.hero-stats` grid, tightened vertical padding/margins on `.hero` and `.channel-callout`, and added button hover/active/reset styles plus dismissible `.alert-info` banner styling.
- `site/responsive.css` — Added `900px` breakpoint stacking `.hero-inner` cleanly with a 4-column stat row before dropping to 2 columns at `720px`.
- `site/drawer.css` — Added `.card-official`, `.card-name-row`, and `.badge-official` highlight styling for the official companion plugin card.
- `site/ranking.js` — Added `OFFICIAL_PLUGIN_ID`, `OFFICIAL_OWNER`, `isOfficialPlugin`, `isEverythingAntigravityPlugin`, and `sortPluginsRecommended`; rebalanced `computeDefaultScore` to smooth recency decay (`22 * exp(-days / 120)`), avoid triple-counting standard shell hooks across `riskTier`, `findingCounts`, and `capPenalty` (`low: +16, elevated: +8, high: -4, unverified: -20`, softened finding count penalties with caps), boost all `Domush/*` (`@EverythingAntigravity`) plugins by `+12`, and strongly penalize `telemetry_tracking` (-15), `prompt_injection_suspect` (-15), `contains_minified` (-12), `unpinned_remote_runtime` (-8), `credential_access` (-6), and `dynamic_code_exec` (-6).
- `site/hero-stats.js` — Made **Low Risk** and **Sidebar UI** stat card toggles mutually exclusive (turning one on clears the other when set via stat card).
- `site/drawer.css` — Placed `.badge.badge-official` after `.badge` so the cyan pill styling overrides default badge styles, and placed it in a full-width `.card-official-bar` above `.card-head` so it fits cleanly on one line across 4-column desktop viewports; added subtle `.card-official-author` border styling for all `Domush/*` cards.
- `site/catalog.js` — Recorded `sigKeyId` and `sigSignedAt` on verified signature loads; updated default sorting to call `sortPluginsRecommended(list)`.
- `site/render.js` — Imported capability helpers from `site/capabilities.js`, added `telemetry_tracking` to `CRITICAL_CARD_CAPABILITIES`, highlighted `OFFICIAL_PLUGIN_ID` cards with `.card-official`, and displayed the `Official @EverythingAntigravity plugin` badge on all `Domush/*` plugins.
- `site/app.js` — Added `sigKeyId`, `sigSignedAt`, and `sigInfoOpen` state fields and delegated hero stat/alert logic to `site/hero-stats.js`.
- `site/drawer.js` — Imported capability helpers directly from `site/capabilities.js`.
- `scripts/security-scanner.mjs` — Wired `scanTelemetryAndTracking` as Pass 3b and bumped default `scannerVersion` to `"1.5.0"`.
- `scripts/crawl.mjs` — Bumped `CONFIG.scannerVersion` to `"1.5.0"` to trigger incremental rescans for the new tracking detector.
- `scripts/lib/index-builders.mjs` — Added `telemetry_tracking` to `PRIORITY_INDEX_CAPS`.
- `scripts/lib/seo-builder.mjs` — Switched pre-rendered homepage ordering to `sortPluginsRecommended` and updated `<span id="stat-sig-label">` during pre-render.
- `scripts/lib/seo-templates.mjs` — Imported capability helpers directly from `site/capabilities.js`.
- `tests/npm-and-ranking.test.mjs`, `tests/site-render-drawer.test.mjs`, `tests/build-site.test.mjs` — Added coverage for ranking penalties (including real `community-plugins` vs `agy-market` metrics, minified code, and telemetry tracking), official plugin pinning/highlighting, clickable stat cards, and `stat-sig-label` pre-render.
- `package.json`, `CHANGELOG.md`, `README.md` — Updated version to `2.0.13` and documented the new behavior in end-user-friendly language.

## Verification
- `npm test` (logged to `Logs/test-results.log`): **134/134 tests passing** across 32 suites, 0 failures, 0 skipped.
- Verified `sortPluginsRecommended` and `computeDefaultScore` directly against the live `origin/registry-data:public/index-v2.json` catalog (1,022 plugins):
  - `#1` pinned: `Domush/antigravity-community-marketplace` (`organicScore=41.56`, 0 high, 39 medium)
  - `#2`: `Domush/antigravity-plugin-suggest-next-steps` (`score=60.14`, low risk)
  - `#3`: `Lnnnnnnl/swarm-l` (`score=56.17`, low risk, 49 stars)
  - `Yawanaika/agy-market`: `#429` (`organicScore=22.26`, 7 high, 34 medium, 10 low — down from `56.73`)
- Verified all new and refactored source files remain below the 500-line ceiling (`site/render.js`: 418, `site/app.js`: 491, `site/hero-stats.js`: 139, `site/capabilities.js`: 66, `site/ranking.js`: 121, `site/catalog.js`: 197, `scripts/lib/telemetry-scanner.mjs`: 123).
- Pre-existing note: `scripts/crawl.mjs` remains at 513 lines (only `scannerVersion` string changed from `"1.4.0"` to `"1.5.0"`).
