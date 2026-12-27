# Plan: `index-v2.json` Compaction, Sharding Roadmap & Issue-Ops Label Resilience

**Date:** 2026-12-27

## Context
Review of the past 2 days of GitHub Actions runs surfaced two actionable issues:
1. `index-v2.json` grew from `866.6 KB` (`1,022` plugins) to `881.0 KB` (`1,039` plugins) in ~24 hours (`+14.4 KB/day`), reaching `92.7%` of `INDEX_HARD_MAX_BYTES` (`950 KB`). At that rate crawls would start failing validation in ~4.5–5 days.
2. Issue `#8` (`[Plugin]: Anthony-Li-Anran/antigravity-latex-studio`) was silently skipped because it was opened without the `plugin-submission` label, and `.github/workflows/issue-ops-submit.yml` only listened to `issues: types: [opened]` with a strict `contains(labels, 'plugin-submission')` guard.

## Changes
1. **Zero-Breaking-Change `index-v2.json` Compaction (`scripts/lib/index-builders.mjs`)**
   - Lower `INDEX_SUMMARY_MAX_LEN` from `200` to `120` (full summary remains in per-plugin detail JSON).
   - Add `selectIndexTags(tags, limit = 5)` filtering redundant discovery/topic noise tags (`agy`, `agy-plugin`, `agy-plugins`, `antigravity`, `antigravity-plugin`, `antigravity-plugins`, `google-antigravity`, `antigravity-ai`, `antigravity-ide`, `antigravity-app`) and capping index tags at `5` (full tags remain in per-plugin detail JSON).
   - Omit `author.avatarUrl` in compact index entries (`buildCompactAuthor` returns `{ login }`; the web portal already derives `https://github.com/<login>.png?size=64` cleanly when `avatarUrl` is absent, and full `avatarUrl` remains in per-plugin detail JSON).
   - Expected result: shrinks `1,022` plugins from `866.6 KB` to `~714.9 KB` (`-151.7 KB` / `-17.5%`), extending `index-v2.json` headroom to `~1,358` plugins (~3 weeks at current growth) with 100% compatibility with deployed `Community Plugins` clients.
2. **Issue-Ops Trigger Resilience (`.github/workflows/issue-ops-submit.yml`)**
   - Trigger on `issues: types: [opened, labeled]`.
   - Accept open non-bot issues when either:
     - `opened` with the `plugin-submission` label or title starting with `[Plugin]: `, or
     - `labeled` with `github.event.label.name == 'plugin-submission'`.
   - Ensure the `plugin-submission` label exists and apply it to Issue `#8` (after pushing) so `Anthony-Li-Anran/antigravity-latex-studio` is audited and processed automatically.
3. **Long-Term Sharding Roadmap**
   - Document `index-v3` sharding (`index-v3.json` manifest + `shards/index-v3-<n>.json` chunks of ~250 plugins / ~180 KB each, Ed25519-signed manifest listing SHA-256 digests per shard) in the summary artifact so the companion `Community Plugins` client and registry can adopt sharding well before crossing ~1,300 plugins.

## Verification
- Unit tests for `selectIndexTags`, `INDEX_SUMMARY_MAX_LEN = 120`, and omitted `author.avatarUrl` in `buildV2IndexEntry`.
- Run `npm test` (logged to `Logs/test-results.log`).
- Re-measure compacted byte size against live `origin/registry-data:public/index-v2.json`.
- Check YAML validity and workflow run status after pushing and labeling Issue `#8`.
