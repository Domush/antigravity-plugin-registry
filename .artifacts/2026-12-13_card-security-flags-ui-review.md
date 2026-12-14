# Implementation Review: Card Security Flag Counts & Critical-Only Threat Pills

**Date:** 2026-12-13  
**Reviewed Scope:** Index builder, schema/parity validation, card & SEO plugin page pill rendering, styles, tests, and docs.

---

## Findings & Verification

1. **Index Exposure & Priority Ordering (`scripts/lib/index-builders.mjs`)**
   - `buildV2IndexEntry` (`scripts/lib/index-builders.mjs:153-168`) now emits `security.findingCounts` (`critical`, `high`, `medium`, `low`) on each `index-v2.json` plugin entry.
   - `selectIndexCapabilities` (`scripts/lib/index-builders.mjs:21-38`) prioritizes critical threat capabilities (`credential_access`, `prompt_injection_suspect`, `runs_shell_hooks`, `unpinned_remote_runtime`, `dynamic_code_exec`) before general capabilities while preserving `prompt_rules_only` for catalog filtering.

2. **Schema & Parity Validation (`scripts/lib/output-validators.mjs`, `scripts/validate-output.mjs`)**
   - `validateV2Index` (`scripts/lib/output-validators.mjs:320-335`) validates `p.security.findingCounts` integer fields when present.
   - `scripts/validate-output.mjs:178-188` enforces parity between `index-v2.json` `security.findingCounts` and `detailDoc.securityReport.findingCounts`.

3. **Card & Plugin Page Pill Rendering (`site/render.js`, `scripts/lib/seo-templates.mjs`, `site/drawer.css`)**
   - `renderFlagCountBadges` (`site/render.js:270-309`) renders non-zero `<N> High` (folding `critical + high` with exact breakdown in the tooltip) and `<M> Med` pills linking directly to `#audit`. Zero counts are omitted.
   - `selectCriticalCardCapabilities` (`site/render.js:239-248`) filters card pills to `CRITICAL_CARD_CAPABILITIES` (`credential_access`, `prompt_injection_suspect`, `runs_shell_hooks`, `unpinned_remote_runtime`, `dynamic_code_exec`).
   - `renderPackageAndCredBadges` (`site/render.js:314-328`) renders `npm` (when `npm.pkg` is set) and `API Key / OAuth` (when `requiresCredentials` is true) alongside `Risk`, flag counts, and critical threat pills, capped at `MAX_CARD_PILLS = 6`.
   - `site/render.js` is 490 lines, `scripts/lib/index-builders.mjs` is 413 lines, and `scripts/lib/seo-templates.mjs` is 384 lines — all under the 500-line ceiling.

4. **Test Suite Verification**
   - `npm test` (`Logs/test-results.log`): **109/109** tests passed across **27** suites, including updated/new assertions in `tests/site-render-drawer.test.mjs`, `tests/validate-output.test.mjs`, and `tests/build-site.test.mjs`.

## Recommended Next Steps
- Inspect the git diff across all modified files and commit/push when ready so the next workflow run regenerates `index-v2.json` with `findingCounts` and deploys the updated web portal.
