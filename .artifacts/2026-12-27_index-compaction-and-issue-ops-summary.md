# Summary: `index-v2.json` Compaction, Sharding Roadmap & Issue-Ops Resilience

**Date:** 2026-12-27
**Version:** `2.0.14`

## Files Modified
- `scripts/lib/index-builders.mjs` — Lowered `INDEX_SUMMARY_MAX_LEN` (`200` → `120`), added `selectIndexTags` (strips boilerplate discovery topics and caps index tags at `5`), and updated `buildCompactAuthor` to omit `author.avatarUrl` in `index-v2.json` (full fields stay intact in `plugins/<owner>/<repo>.json`; web portal already derives `https://github.com/<login>.png?size=64`).
- `.github/workflows/issue-ops-submit.yml` — Triggered on `issues: types: [opened, labeled]`, processing open non-bot issues when labeled `plugin-submission` or opened with a `[Plugin]: ` title prefix.
- `tests/issue-ops-summary.test.mjs` — Added coverage for `selectIndexTags`, omitted `author.avatarUrl`, and `120`-char index summary truncation.
- `package.json`, `CHANGELOG.md`, `README.md` — Bumped version to `2.0.14` and updated end-user documentation.
- `.artifacts/2026-12-27_index-compaction-and-issue-ops.md` — Plan artifact.

## Impact (Measured on `origin/registry-data:public/index-v2.json`)
- Before: `866.6 KB` (`1,022` plugins) / `881.0 KB` (`1,039` plugins, `92.7%` of the `950 KB` cap).
- After compaction: `~714.9 KB` (`1,022` plugins, **-151.7 KB / -17.5%**), averaging `~716 B/plugin` → headroom up to **`~1,358` plugins** (~3 weeks at current `+17 plugins/day` growth) with **zero client breaking changes**.

## Long-Term Sharding Roadmap (`index-v3`)
Before reaching ~`1,300` plugins, coordinate a companion `Domush/antigravity-community-marketplace` client release with:
- `index-v3.json` (signed manifest, `< 10 KB`): `{ schemaVersion: 3, generatedAt, totalPlugins, shardSize, shards: [{ path, count, bytes, sha256 }] }`
- `shards/index-v3-<n>.json`: deterministic lexicographic chunks (~`250` plugins / `~180 KB` each, well under the `1 MiB` MCP cap)
- Keep `index-v2.json` as an immutable pointer/stub only if needed during transition, verified by `scripts/validate-output.mjs` and `scripts/sign-registry.mjs`.
