# Summary: Crawler Fetch/Stream Timeouts, Translation Circuit Breaker & Time-Budget Checkpointing

## Created & Modified Files
- **Created:** `scripts/lib/crawl-cache.mjs` — extracted `loadJsonSafe`, `applyCacheHitDetail`, and `preservePreviousCatalogEntry` to isolate cache-hit refresh and preserved catalog fallback logic.
- **Modified:** `scripts/lib/github-client.mjs` — added per-request `AbortSignal.timeout` (`30s` default) and transient timeout/network error retries inside `githubFetch`.
- **Modified:** `scripts/lib/archive.mjs` — passed fetch timeout (`45s`) and bounded tarball stream extraction (`60s` `AbortController` signal) inside `downloadAndExtractTarball`.
- **Modified:** `scripts/lib/translator.mjs` — added a `60s` rate-limit circuit breaker (`resetTranslationCircuit`) after `429`/`5xx` throttling responses, reduced chunk request timeout to `6s`, and bounded skill/agent translation concurrency (`3`).
- **Modified:** `scripts/lib/index-builders.mjs` — added `withTimeout` helper for per-repository deadline enforcement.
- **Modified:** `scripts/crawl.mjs` — wrapped each repository crawl in a `150s` watchdog (`repoTimeoutMs`), increased default `scanConcurrency` from `4` to `6`, added 25-repo progress logging, and added a soft `90m` `crawlTimeBudgetMs` guard preserving unvisited catalog entries so validation, signing, commit, and deployment complete cleanly.
- **Modified:** `.github/workflows/crawl-registry.yml`, `package.json` (`v2.0.9`), `CHANGELOG.md`, `tests/github-client.test.mjs`, `tests/translator-and-readme.test.mjs`.

## Verification
- Syntax checks across all modified crawler modules passed.
- `npm test` passed (`123/123` tests across `30` suites, logged in `Logs/test.log`).
