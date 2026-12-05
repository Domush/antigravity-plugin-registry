# Plan: Minify `index.json` Output in `scripts/crawl.mjs`

- **Date:** 2026-12-04
- **Goal:** Resolve the `crawl-and-build` GitHub Actions failure where `index.json` reached 986.2 KB and exceeded `INDEX_HARD_MAX_BYTES` (`950 * 1024` bytes) in `scripts/validate-output.mjs`.

## Implementation Steps

1. **Minify `index.json` serialization in `scripts/crawl.mjs`:**
   - Change `JSON.stringify(nextIndex, null, 2) + "\n"` to `JSON.stringify(nextIndex) + "\n"`.
   - Keep per-plugin detail files (`plugins/<owner>/<repo>.json`) unchanged.
   - Keep `index.json` schema, fields, and deterministic sorting intact so `site/`, `scripts/sign-registry.mjs`, `scripts/validate-output.mjs`, and the companion MCP client require zero changes.
2. **Verify with tests:**
   - Run `npm test` and write test output to `Logs/test-results-minify-index.log`.
   - Verify `scripts/validate-output.mjs` passes on a minified `index.json` fixture/output.
3. **Document review & summary:**
   - Save review artifact `2026-12-04_minify-index-json-review.md` and summary artifact `2026-12-04_minify-index-json-summary.md` in `.artifacts/`.

## Edge Cases

- `scripts/sign-registry.mjs` signs raw file bytes of `index.json` and writes `index.json.sig`; minifying `index.json` before signing is completely compatible.
- `scripts/crawl.mjs` reads `prevIndex` via `JSON.parse`, which handles both pretty-printed and minified JSON.
- `site/catalog.js` verifies the Ed25519 signature over `rawBuf` and parses with `JSON.parse`, which handles minified JSON.

## Verification Strategy

- Run `npm test` after editing `scripts/crawl.mjs` and confirm all tests pass with 0 failures.
