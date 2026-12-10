# Summary: Batch GraphQL Release Resolution & Transient Error Protection

- **Date:** 2026-12-10
- **Version:** `2.0.4` (`package.json`)
- **Verification:** `npm test` passed (`101/101` tests across `25` suites, `Logs/registry-test.log`).

## Created & Modified Files
- `scripts/lib/graphql-releases.mjs` — Added `buildBatchReleaseQuery`, `extractTargetFromGraphQLNode`, and `resolveBatchTargetsViaGraphQL` to batch-resolve up to 40 repositories per `POST /graphql` query.
- `scripts/lib/github-client.mjs` — Extended `githubFetch` for `POST` requests and added `resolveTargetReleasesBatch` with automatic REST fallback.
- `scripts/crawl.mjs`, `scripts/lib/index-builders.mjs` — Pre-resolved candidate targets in batch, retained valid existing catalog entries on transient fetch/rate-limit errors, and extracted `pruneStaleDetails` so `scripts/crawl.mjs` stays within the 500-line ceiling.
- `tests/github-client.test.mjs` — Added unit tests for batched GraphQL release/branch resolution and draft/prerelease/missing handling.
- `package.json`, `CHANGELOG.md` — Bumped version to `2.0.4` and updated release notes.
