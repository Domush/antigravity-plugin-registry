# Summary: Slim `index-v2.json` Schema, Legacy v1 Update Stub, Weighted Default Ranking, npm Signals & 2-Row Card Pills

- **Date:** 2026-12-10
- **Version:** `2.0.1` (`package.json`, `crawlerVersion: "2.0.0"`, `config/client-release.json` `minSupportedVersion: "1.1.0"`)
- **Verification:** `npm test` passed (`98/98` tests across `25` suites, logged to `Logs/registry-test.log`).

## Created Files
- `site/ranking.js` — Shared bounded `0–100` `computeDefaultScore` helper balancing log-scaled stars, recency decay, verified npm weekly downloads, security risk tier, and UI/release richness.
- `scripts/lib/npm-client.mjs` — Public npm package discovery from `package.json`, GitHub repository ownership verification against `registry.npmjs.org`, weekly download retrieval via `api.npmjs.org`, and 24-hour stale download refresh.
- `scripts/lib/index-builders.mjs` — `buildDetailDoc`, `buildV2IndexEntry`, `upgradeLegacyDetailToV2`, `selectIndexCapabilities`, and `buildLegacyUpdateStubEntry` builders.
- `scripts/lib/output-validators.mjs` — Modular schema, size-cap, and field validators for legacy `index.json` (`schemaVersion: 1`, 1-entry stub) and slim `index-v2.json` (`schemaVersion: 2`).
- `tests/npm-and-ranking.test.mjs` — Unit tests for npm ownership verification, download refresh, weighted ranking, and `npmOnly` filtering.

## Modified Files
- `scripts/crawl.mjs` — Upgraded pipeline to `schemaVersion: 2`, writing slim `index-v2.json`, enriched self-contained `plugins/<owner>/<repo>.json` detail documents, and the 1-entry `index.json` legacy update stub (with automatic v1 → v2 detail upgrade on incremental runs).
- `scripts/sign-registry.mjs` — Signs `index.json`, `index-v2.json`, and `denylist.json` with Ed25519 `.sig` envelopes.
- `scripts/validate-output.mjs` — Validates `denylist.json`, 1-entry `index.json`, `index-v2.json` (< 950 KB hard cap), v2 detail parity, and orphan checks against `index-v2.json`.
- `scripts/build-site.mjs`, `scripts/lib/seo-builder.mjs`, `scripts/lib/seo-templates.mjs` — Switched static site generation to `index-v2.json`, `default` ranking order, and detail-first provenance/license hydration.
- `site/catalog.js`, `site/filters.js`, `site/render.js`, `site/drawer.js`, `site/drawer.css`, `site/index.html`, `site/app.js`, `site/plugin-page.js` — Switched to `index-v2.json` + `.sig`, added `default` (`Recommended`) sort and `chk-npm-only` (`?npm=1`) filter, hydrated drawer metadata from detail files, and expanded card badges up to 6 pills clamped cleanly to 2 rows.
- `.github/workflows/crawl-registry.yml`, `.github/workflows/issue-ops-submit.yml` — Updated signing step descriptions.
- `tests/validate-output.test.mjs`, `tests/signing-cli.test.mjs`, `tests/build-site.test.mjs`, `tests/site-filters.test.mjs`, `tests/site-render-drawer.test.mjs` — Updated fixtures and added assertions for v1 stub enforcement, `default` sort, `npmOnly`, and 6-pill/2-row clamping.
- `package.json`, `config/client-release.json`, `README.md`, `CHANGELOG.md` — Bumped version to `2.0.0`, set `minSupportedVersion` to `1.1.0`, and updated user-facing documentation.
