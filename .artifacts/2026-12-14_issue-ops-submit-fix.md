# Plan: Fix Issue-Ops Submit & Audit Comment Formatter for Slim v2 Schema

## Goal
Resolve the `TypeError: Cannot read properties of undefined (reading 'ref')` failure in `.github/workflows/issue-ops-submit.yml` (`submit-and-audit` job) caused by reading removed v1 `indexEntry` fields (`release`, `repoUrl`, `surface.uiSlots`) after the slim `index-v2.json` migration.

## Root Cause
1. In `.github/workflows/issue-ops-submit.yml` (`Post audit results and close issue` step), when `summary.status` is `"indexed"` or `"cached"`, the script reads `e = summary.indexEntry` and accesses:
   - `e.release.ref`, `e.release.sha`, `e.release.contentTreeSha256`
   - `e.repoUrl`
   - `e.surface.uiSlots` (when `e.surface.hasSidebarUi` is `true`)
2. Since `schemaVersion: 2`, `summary.indexEntry` is built by `buildV2IndexEntry(detailDoc)` (`scripts/lib/index-builders.mjs`), which deliberately omits `release`, `repoUrl`, and `surface.uiSlots` (storing them in the per-plugin detail file `plugins/<owner>/<repo>.json`).
3. Additionally, on `status: "cached"` in `scripts/crawl.mjs`, `writeTargetSummary` omitted `detail` metadata and `findings`, leaving cached submission comments without findings or full release provenance.

## Implementation Steps
1. **Create `scripts/lib/issue-ops-summary.mjs`**:
   - Extract the issue-ops comment, label, state reason, and step-failure synthesis logic into a pure, well-documented helper (`buildIssueOpsAuditResult`).
   - Resolve `release`, `repoUrl`, `surface.uiSlots`, and `securityReport.findings` from `detailDoc` / `summary.detail` with safe fallbacks so missing or partial fields never throw `TypeError`.
2. **Update `scripts/crawl.mjs` & `scripts/lib/crawl-cache.mjs`**:
   - Include `detail: { repoUrl, release, surface }` and `findings` in `writeTargetSummary` for both `"indexed"` and `"cached"` outcomes.
3. **Update `.github/workflows/issue-ops-submit.yml`**:
   - Dynamically import `./scripts/lib/issue-ops-summary.mjs` in the `Post audit results and close issue` step.
   - Read `./registry-data/public/plugins/${summary.indexEntry.id}.json` when available (in addition to `summary.detail`) so the formatter always has full detail provenance.
4. **Add Unit Tests (`tests/issue-ops-summary.test.mjs`)**:
   - Cover `"indexed"` and `"cached"` with slim v2 `indexEntry` + `detail` / `detailDoc`, `hasSidebarUi: true` with and without `uiSlots`, findings truncation (> 15) and table pipe escaping, missing optional fields, and failure/blocked/rejected paths.
   - Verify `npm test` passes with zero errors or warnings and log output to `Logs/issue-ops-summary-test.log`.

## Verification Strategy
- Run `npm test` (writing output to `Logs/issue-ops-summary-test.log`) and verify all test suites pass.
- Verify dynamic `import()` from CJS context (simulating `actions/github-script@v7`).
