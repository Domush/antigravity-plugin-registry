# Review: Minify `index.json` Output in `scripts/crawl.mjs`

- **Date:** 2026-12-04
- **Scope:** `scripts/crawl.mjs` (`index.json` serialization)

## Findings

1. **[Resolved] `index.json` pretty-printing overhead (`scripts/crawl.mjs:389`):**
   - Pretty-printing with `JSON.stringify(nextIndex, null, 2)` added ~29% whitespace overhead (on `origin/registry-data`, 418 plugins occupied 873.4 KB pretty-printed vs. 624.0 KB minified).
   - Switching to compact `JSON.stringify(nextIndex) + "\n"` brings a 986.2 KB index down to ~704 KB, well below `INDEX_HARD_MAX_BYTES` (`950 * 1024`) in `scripts/validate-output.mjs`.
2. **Compatibility check:**
   - `scripts/validate-output.mjs`, `scripts/sign-registry.mjs`, `scripts/crawl.mjs` (`prevIndex` load), and `site/catalog.js` all parse `index.json` with `JSON.parse` or sign raw bytes, so minified JSON is 100% compatible.
   - Per-plugin detail files (`plugins/<owner>/<repo>.json`) remain untouched.

## Recommended Next Steps

1. Commit and push the change to `main` so the next scheduled or manually dispatched `crawl-registry.yml` run produces a minified `index.json`.
2. Monitor `index.json` size warnings (`INDEX_WARN_BYTES = 700 KB`) as the catalog approaches ~600+ plugins, when pagination or field trimming will be needed.
