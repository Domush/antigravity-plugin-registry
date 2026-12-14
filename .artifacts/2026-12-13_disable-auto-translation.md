# Plan: Disable Automatic Translation in Crawler

## Goal

Disable automatic non-English translation during registry crawls so full-catalog scans complete without stalling on translation parsing or rate-limited external requests, while keeping English README discovery active.

## Detailed Changes

1. Update `scripts/crawl.mjs` (`CONFIG.autoTranslate`) so translation defaults to disabled (`process.env.AUTO_TRANSLATE === "true"`).
2. Explicitly set `AUTO_TRANSLATE: "false"` in `.github/workflows/crawl-registry.yml` and `.github/workflows/issue-ops-submit.yml`.
3. Update `package.json` (`2.0.10`), `README.md`, and `CHANGELOG.md` to reflect English README discovery without active auto-translation.

## Verification Strategy

- Run `npm test` inside `c:\GitHub\antigravity-plugin-registry` and log output to `Logs/npm-test.log`.
- Verify `CONFIG.autoTranslate` defaults to `false`.
- Commit and push to `origin main`, then trigger `crawl-registry.yml` and confirm it progresses past the previous stall point cleanly.
