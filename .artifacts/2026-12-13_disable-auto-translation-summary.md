# Summary: Disable Automatic Translation in Crawler

## Implemented Behavior

- Changed `CONFIG.autoTranslate` in `scripts/crawl.mjs` so automatic translation is disabled by default (`process.env.AUTO_TRANSLATE === "true"` required to opt in), while preserving English README variant discovery (`README.en.md`, `README_en.md`, `README-en.md`, `.antigravity-plugin/README.en.md`, `docs/README.en.md`).
- Set `AUTO_TRANSLATE: "false"` explicitly in `.github/workflows/crawl-registry.yml` and `.github/workflows/issue-ops-submit.yml`.
- Bumped `package.json` to `2.0.10` and updated `README.md` and `CHANGELOG.md`.

## Files Modified & Created

- `scripts/crawl.mjs`
- `.github/workflows/crawl-registry.yml`
- `.github/workflows/issue-ops-submit.yml`
- `package.json`
- `README.md`
- `CHANGELOG.md`
- `.artifacts/2026-12-13_disable-auto-translation.md`
- `.artifacts/2026-12-13_disable-auto-translation-summary.md`
