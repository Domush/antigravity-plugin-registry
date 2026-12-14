# Summary: Eliminate ReDoS Hang in Security Scanner Context Evaluator

## Root Cause & Fix

- Fixed catastrophic exponential regex backtracking (`O(2^N)`) in `isProcessSpawnFalsePositive` (`scripts/lib/scanner-context.mjs`) by excluding backslash (`\`) from `[^/\\\r\n]` and gating on `/\.\s*exec\s*\(/`.
- Made lookback checks in `extractCodeOnlyLines` (`scripts/lib/code-comments.mjs`) constant-time (`buf.slice(-32)`).
- Eliminated nested quantifier backtracking in `MD_LINK_TARGET_RE` (`scripts/lib/translator.mjs`).
- Re-enabled automatic non-English translation by default across `scripts/crawl.mjs`, `.github/workflows/crawl-registry.yml`, and `.github/workflows/issue-ops-submit.yml`.
- Added ReDoS regression test in `tests/semgrep-and-gemini-rules.test.mjs`.
- Updated `package.json` (`2.0.11`) and `CHANGELOG.md`.

## Files Modified & Created

- `scripts/lib/scanner-context.mjs`
- `scripts/lib/code-comments.mjs`
- `scripts/lib/translator.mjs`
- `tests/semgrep-and-gemini-rules.test.mjs`
- `package.json`
- `CHANGELOG.md`
- `.artifacts/2026-12-13_redos-scanner-fix.md`
- `.artifacts/2026-12-13_redos-scanner-fix-summary.md`
