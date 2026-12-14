# Plan: Crawler Fetch/Stream Timeouts, Translation Circuit Breaker & Time-Budget Checkpointing

## Goal
Prevent `Crawl and Publish Plugin Registry` workflow runs from stalling at 90–120 minutes and losing catalog progress when a `scannerVersion` bump invalidates all ~745 cached plugins simultaneously.

## Implementation Phases

### Phase 1 — Transport & Stream Timeouts (`github-client.mjs`, `archive.mjs`)
1. Enforce an explicit `AbortSignal.timeout(timeoutMs)` inside `githubFetch` (`30s` default API timeout, `45s` tarball override) and retry transient timeout/network errors cleanly within the retry budget.
2. Wrap `downloadAndExtractTarball` stream extraction (`tar-stream` + `gunzip` + `Readable.fromWeb`) in a `60s` bounded `AbortController` timeout so stalled GitHub/CDN response bodies abort cleanly instead of holding worker slots open indefinitely.

### Phase 2 — Translation Rate-Limit Circuit Breaker (`translator.mjs`)
1. Track consecutive Google Translate `429`/server throttling responses in a cooldown window (`60s` default) so subsequent plugins fail open immediately (`0ms`) instead of waiting through thousands of rate-limited sequential retries.
2. Bound per-chunk translation timeout (`6s`) and translate `skills`/`agents` descriptions concurrently (`3` at a time) rather than one-by-one.

### Phase 3 — Per-Repo Watchdog & Graceful Time-Budget Checkpointing (`crawl.mjs`, `crawl-registry.yml`)
1. Wrap each repository crawl/scan task in a `150s` per-repo watchdog timeout (`repoTimeoutMs`) so one stuck repository falls back cleanly to its preserved catalog entry without blocking other workers.
2. Raise default `scanConcurrency` from `4` to `6`, log progress every 25 repositories, and enforce a soft `CRAWL_TIME_BUDGET_MS` (`90m` in `crawl-registry.yml` inside the `120m` job) that preserves unscanned cached entries and allows validation, signing, commit, and GitHub Pages deploy to persist progress cleanly.

## Verification Strategy
- Add unit tests in `tests/github-client.test.mjs` verifying `githubFetch` timeout retries and `downloadAndExtractTarball` stream timeout cleanup.
- Add unit tests in `tests/translator-and-readme.test.mjs` verifying translation circuit-breaker cooldown activation after `429` throttling.
- Execute `npm test` cleanly with logs in `Logs/` and verify live on `workflow_dispatch`.
