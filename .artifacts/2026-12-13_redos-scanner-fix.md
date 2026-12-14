# Plan: Eliminate ReDoS Hang in Security Scanner Context Evaluator

## Root Cause

In `scripts/lib/scanner-context.mjs`, `isProcessSpawnFalsePositive` evaluated `/\/(?:\\.|[^/\r\n])+\/[gimsuvy]*\s*\.\s*exec\s*\(/` on Semgrep `CODE_JS_PROCESS_SPAWN` findings. Because `[^/\r\n]` matched backslash (`\`), it overlapped ambiguously with `\\.`, causing exponential `O(2^N)` backtracking when scanning bundled JS lines with many consecutive escaped backslashes (observed on `gjellerup1857/*`'s `scripts/capture-subagent.mjs`). That synchronous main-thread freeze starved Node's event loop so `withTimeout` timers never fired.

## Changes

1. Fix `scripts/lib/scanner-context.mjs` regex character classes to be strictly mutually exclusive (`/\/(?:\\[^\r\n]|[^/\\\r\n])+\/[gimsuvy]*\s*\.\s*exec\s*\(/`) and short-circuit on `/\.\s*exec\s*\(/`.
2. Slice trailing lookback (`buf.slice(-32)`) in `scripts/lib/code-comments.mjs` to avoid `O(L^2)` checks on long minified JS lines.
3. Remove nested `+` quantifier from `MD_LINK_TARGET_RE` in `scripts/lib/translator.mjs`.
4. Add adversarial regression test in `tests/semgrep-and-gemini-rules.test.mjs`.
5. Bump `package.json` (`2.0.11`) and update `CHANGELOG.md`.

## Verification Strategy

- Re-run `npm test` (logged to `Logs/npm-test.log`).
- Re-run the local context-filter probe across all 10 candidate repos (`gjellerup1857/*`, `tractorjuice/arckit-antigravity`, etc.) that previously hung indefinitely.
- Push to `origin main` and re-run `crawl-registry.yml`.
