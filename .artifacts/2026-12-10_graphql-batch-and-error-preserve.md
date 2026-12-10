# Plan: Batch GraphQL Release Resolution & Preserve Entries on Transient Errors

- **Date:** 2026-12-10
- **Status:** In Progress

## Goal
Eliminate GitHub API 403 rate-limit exhaustion during full/incremental crawls and prevent transient errors from dropping valid plugins from `index-v2.json`.

## Steps
1. Add `scripts/lib/graphql-releases.mjs` to resolve `latestRelease` + `defaultBranchRef` target commit SHAs in batches of 40 repos via `POST /graphql` (~18 API calls instead of ~1,400+ REST calls).
2. Wire `resolveTargetReleasesBatch` into `scripts/lib/github-client.mjs` (`githubFetch` supporting `POST` + JSON body) with automatic fallback to REST `resolveTargetRelease(repo)` for any unresolved entry or unauthenticated run.
3. Update `scripts/crawl.mjs` to pre-resolve targets in batch and preserve existing intact `index-v2.json` entries (unless denylisted) if a transient GitHub/network error occurs.
4. Add unit tests in `tests/github-client.test.mjs`, bump version (`2.0.4`), update `CHANGELOG.md`, and run `npm test`.
