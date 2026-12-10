# Summary: Full Card Descriptions, 2-Row Titles, Unclipped Pills & Clickable Author Filter

- **Date:** 2026-12-10
- **Version:** `2.0.3` (`package.json`)
- **Verification:** `npm test` passed (`100/100` tests across `25` suites, `Logs/registry-test.log`).

## Modified & Created Files
- `site/dom-utils.js` — Extracted `loadJsonStorage`, `showToast`, `copyText`, and `applyTheme` so `site/app.js` stays within 483 lines.
- `site/drawer.css` — Removed fixed `max-height: 48px` clipping on `.card .pill-row`, removed `.card-summary` line clamping / `.desc-toggle`, enabled 2-line title clamping on `.card-name`, and styled `.author-filter-btn` and `.author-chip`.
- `site/render.js` — Rendered full `.card-summary` directly without Read more toggles, separated `.card-title-group` from `.card-sub`, and rendered clickable `[data-filter-author]` buttons.
- `site/filters.js`, `site/catalog.js`, `site/app.js` — Added exact case-insensitive `author` filtering (`?author=<login>`), active author chip with click-to-clear, and boot/`document.fonts.ready` `clampCardPillRows` runs.
- `tests/site-filters.test.mjs`, `tests/site-render-drawer.test.mjs`, `tests/npm-and-ranking.test.mjs` — Added coverage for author URL sync, exact author filtering, full summary rendering, and clickable author buttons.
- `package.json`, `CHANGELOG.md` — Bumped version to `2.0.3` and documented user-facing improvements.
