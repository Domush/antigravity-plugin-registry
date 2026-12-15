# Summary: Fix Issue-Ops Submit & Audit Comment Formatter (`submit-and-audit`)

- **Date:** 2026-12-14
- **Version:** `2.0.12`
- **Verification:** `npm test` passed (`129/129` tests across `31` suites, logged to `Logs/issue-ops-summary-test.log`).

## Root Cause
In `.github/workflows/issue-ops-submit.yml`, the `"Post audit results and close issue"` step read `e.release.ref`, `e.release.sha`, `e.release.contentTreeSha256`, `e.repoUrl`, and `e.surface.uiSlots` directly from `summary.indexEntry`. After the `schemaVersion: 2` slim index migration (`buildV2IndexEntry`), those fields are stored in the per-plugin detail JSON (`plugins/<owner>/<repo>.json`) rather than the compact `index-v2.json` entry, causing `TypeError: Cannot read properties of undefined (reading 'ref')`. Additionally, cached submissions in `scripts/crawl.mjs` omitted detail metadata and findings from `crawl-summary.json`.

## Changes Made
- **Created `scripts/lib/issue-ops-summary.mjs`**: Extracted `buildIssueOpsAuditResult` to build the issue comment, label, and close state from `crawl-summary.json` and the per-plugin detail document (`detailDoc` / `summary.detail`), with defensive guards for missing optional fields (`release`, `repoUrl`, `uiSlots`, `findings`).
- **Updated `scripts/crawl.mjs`**: Added `buildSummaryDetail` and included `detail` (`repoUrl`, `release`, `surface`) and `findings` in `writeTargetSummary` for both `"indexed"` and `"cached"` outcomes.
- **Updated `.github/workflows/issue-ops-submit.yml`**: Loaded `./registry-data/public/plugins/<owner>/<repo>.json` when present and delegated comment formatting to `buildIssueOpsAuditResult` via dynamic `import()`.
- **Created `tests/issue-ops-summary.test.mjs`**: Added 5 unit tests covering slim v2 `indexed` and `cached` entries, missing optional fields, `> 15` findings truncation, pipe escaping, and failure/error states.
- **Updated `package.json` & `CHANGELOG.md`**: Bumped version to `2.0.12` and documented the fix.

## Files Created & Modified
- `scripts/lib/issue-ops-summary.mjs` (created)
- `tests/issue-ops-summary.test.mjs` (created)
- `scripts/crawl.mjs` (modified)
- `.github/workflows/issue-ops-submit.yml` (modified)
- `package.json` (modified)
- `CHANGELOG.md` (modified)
- `.artifacts/2026-12-14_issue-ops-submit-fix.md` (created)
- `.artifacts/2026-12-14_issue-ops-submit-fix-summary.md` (created)
- `Logs/issue-ops-summary-test.log` (created)
