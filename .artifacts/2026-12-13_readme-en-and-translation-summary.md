# Implementation Summary: English README Discovery & Free Auto-Translation

**Date:** 2026-12-13  
**Status:** Complete & Verified (`npm test`: 121 passed, 0 failed across 30 suites)

---

## Created & Modified Files

- **Created:** `scripts/lib/readme-resolver.mjs`
  - Added `selectAndReadReadme` to prioritize English README variants (`README.en.md`, `README_en.md`, `README-en.md`, `README.en-US.md`, `README.en-GB.md`, `README.english.md`) across `.antigravity-plugin/`, repository root, and `docs/`/`doc/` before falling back to non-English default `README.md` files.
- **Created:** `scripts/lib/translator.mjs`
  - Added `isLikelyNonEnglish`, `splitTextIntoChunks`, `translateText`, `translateMarkdown`, and `translatePluginContent`.
  - Uses the free, zero-key Google Translate `POST https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t` endpoint with chunking, retries on transient `429`/`5xx` responses, timeout bounds, and fail-open fallback to original text.
  - Preserves fenced code blocks, inline code spans, Markdown link/image URL targets, bare URLs, and HTML tags when translating Markdown.
- **Modified:** `scripts/lib/plugin-parser.mjs`
  - Updated `validateAndParsePlugin` to resolve READMEs via `selectAndReadReadme` and expose `readmeFile` alongside `readmeMarkdown`.
- **Modified:** `scripts/crawl.mjs` & `scripts/security-scanner.mjs`
  - Integrated `translatePluginContent` after security scanning (`AUTO_TRANSLATE !== "false"`) to translate non-English `summary`, `readmeMarkdown`, `skills[].description`, and `agents[].description` fields while enforcing schema character/byte caps (`240` chars / `32 KB`).
  - Bumped `scannerVersion` from `1.3.0` to `1.4.0` so existing cached catalog entries refresh on the next incremental crawl.
- **Created:** `tests/translator-and-readme.test.mjs`
  - Added offline unit tests for English README precedence, non-English language detection, Markdown span preservation, retry/fail-open handling, and `translatePluginContent`.
- **Modified:** `README.md`, `CHANGELOG.md`, `package.json`
  - Documented English README prioritization and automatic translation in `README.md` and `CHANGELOG.md` (`2.0.8`) and updated `package.json` version to `2.0.8`.
- **Artifact & Logs:**
  - Plan: `.artifacts/2026-12-13_readme-en-and-translation.md`
  - Test log: `Logs/test-results.log`

---

## Verification

- Executed `npm test` after the final edit (`Logs/test-results.log`): **121 tests passed, 0 failed, 0 skipped** across **30 suites**.
- Executed single-repo live dry crawl (`TARGET_REPO=1058772968-dotcom/antigravity-office-preview`, `Logs/dry-crawl.log`):
  - Translated `summary` (240 chars) and `readmeMarkdown` (8,909 chars, fenced code blocks preserved, zero placeholder leaks) to English.
  - `validate-output.mjs` passed with **0 errors and 0 warnings**.
