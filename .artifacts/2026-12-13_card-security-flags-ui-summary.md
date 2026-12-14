# Final Implementation Summary: Card Security Flag Counts & Critical-Only Threat Pills

**Date:** 2026-12-13  
**Package Version:** `2.0.6` → `2.0.7`

---

## Created & Modified Files

- `scripts/lib/index-builders.mjs` — Added `findingCounts` to `buildV2IndexEntry().security` and updated `selectIndexCapabilities` to prioritize critical threat capabilities while preserving `prompt_rules_only`.
- `scripts/lib/output-validators.mjs` & `scripts/validate-output.mjs` — Added `security.findingCounts` schema checks and index/detail parity validation.
- `site/render.js` — Added `CRITICAL_CARD_CAPABILITIES`, `selectCriticalCardCapabilities`, `renderFlagCountBadges`, and `renderPackageAndCredBadges`; updated `renderCard` to show the `Risk` badge, non-zero `High`/`Med` flag counts, critical-only threat pills, `npm`, and `API Key / OAuth` (hiding `Sidebar UI` and non-critical capability pills from cards).
- `scripts/lib/seo-templates.mjs` — Updated standalone per-plugin page hero pill rows to share `renderFlagCountBadges`, `selectCriticalCardCapabilities`, and `renderPackageAndCredBadges`.
- `site/drawer.css` — Added `.badge-flag-count` (`tabular-nums`) and `.badge-npm` styling.
- `tests/site-render-drawer.test.mjs`, `tests/validate-output.test.mjs`, `tests/build-site.test.mjs` — Updated card pill assertions and added coverage for `findingCounts` parity, critical capability prioritization, `High`/`Med` counts, `npm`, and `API Key / OAuth` badges.
- `README.md`, `CHANGELOG.md`, `package.json` — Updated portal description, added `[2.0.7]` changelog entry, and bumped package version to `2.0.7`.
- `.artifacts/2026-12-13_card-security-flags-ui.md`, `.artifacts/2026-12-13_card-security-flags-ui-review.md` — Plan and review artifacts.
- `Logs/test-results.log` — Full test runner log (`109` tests / `27` suites passing).
