# Implementation Plan: English README Discovery & Free Auto-Translation

**Date:** 2026-12-13  
**Goal:** Prefer English README variants (`README.en.md`, `README_en.md`, `README-en.md`, etc.) during plugin parsing, and automatically translate remaining non-English plugin summaries, READMEs (preserving Markdown code blocks and URLs), and skill/agent descriptions to English during crawling using the free, no-key Google Translate endpoint with graceful fallback.

---

## Implementation Phases

### Phase 1: Language Detection & Free Translation Module (`scripts/lib/translator.mjs`)
1. Implement `isLikelyNonEnglish(text, { minChars, minNonLatinRatio })`:
   - Strip fenced code blocks, inline code spans, URLs, and HTML tags before inspecting prose.
   - Detect non-Latin scripts (Han/CJK, Hiragana/Katakana, Hangul, Cyrillic, Arabic, Hebrew, Thai, Devanagari, Greek, etc.) using Unicode script/range checks with ratio and minimum-character thresholds so English text with occasional emojis, symbols, or foreign names is not falsely flagged.
   - Detect common non-English Latin-script languages (e.g., Spanish, French, German, Portuguese, Italian, Dutch, Polish, Turkish, Vietnamese) via diacritic density + language stopword comparison against English stopwords.
2. Implement `translateText(text, { fetchFn, timeoutMs, maxChunkChars })`:
   - Uses `POST https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t` with `application/x-www-form-urlencoded` body (`q=...`), requiring zero API keys.
   - Checks detected source language (`data[2]`): if `"en"` (or `en-*`), returns the original text unchanged.
   - Splits long text into chunks up to ~3,500 chars on paragraph/heading/line boundaries.
   - Enforces request timeout (`AbortSignal.timeout`), retry/backoff on transient `429`/`5xx`, and fails open by returning the original text if translation fails or is rate-limited.
3. Implement `translateMarkdown(markdown, options)`:
   - Splits Markdown by fenced code blocks (` ``` ` / `~~~`) so code blocks are never altered or sent to the translator.
   - Inside prose segments, masks inline code spans (`` `...` ``), autolinks (`<https://...>`), Markdown link/image URL targets (`](...)`), and standalone HTML tag lines with alphanumeric tokens (`AGYPH<n>X`), restores them after translation, and falls back to the original segment if placeholder integrity breaks.
4. Implement `translatePluginContent({ summary, readmeMarkdown, skills, agents, maxReadmeBytes }, options)`:
   - Translates non-English `summary` (sliced to 240 chars after translation), `readmeMarkdown` (sliced to `maxReadmeBytes` after translation), and non-English `skills[i].description` / `agents[i].description` (sliced to 240 chars), leaving `manifest` structure intact.

### Phase 2: English README Resolution (`scripts/lib/plugin-parser.mjs`)
1. Add `selectReadmeFile(files, readFileFn)` (or inline helper in `plugin-parser.mjs`):
   - Match English README filenames (case-insensitive): `.en.md`, `_en.md`, `-en.md`, `.en-us.md`, `_en_us.md`, `.en-gb.md`, `.english.md`.
   - Precedence order:
     1. `.antigravity-plugin/README.<en>.md`
     2. `.antigravity-plugin/README.md` if it exists and is already English; otherwise root `README.<en>.md`
     3. Root `README.<en>.md`
     4. `docs/README.<en>.md` or `doc/README.<en>.md` (when no `.antigravity-plugin/README.md` or root `README.md` is English)
     5. `.antigravity-plugin/README.md`
     6. Root `README.md`
2. Return `readmeFile` alongside `readmeMarkdown` from `validateAndParsePlugin` (preserving existing return fields).

### Phase 3: Crawler Integration (`scripts/crawl.mjs` & `scripts/security-scanner.mjs`)
1. Add `CONFIG.autoTranslate = process.env.AUTO_TRANSLATE !== "false"` in `scripts/crawl.mjs`.
2. After `validateAndParsePlugin` succeeds in `scripts/crawl.mjs`, run `translatePluginContent` when `CONFIG.autoTranslate` is enabled, passing translated `summary`, `readmeMarkdown`, `skills`, and `agents` into `buildDetailDoc`.
3. Bump `scannerVersion` from `"1.3.0"` to `"1.4.0"` in `scripts/crawl.mjs` and `scripts/security-scanner.mjs` so cached non-English entries refresh cleanly on the next incremental crawl.

### Phase 4: Tests, Documentation & Verification
1. Add comprehensive offline unit tests in `tests/translator-and-readme.test.mjs` covering:
   - English README precedence (`.antigravity-plugin/README.en.md`, root `README.en.md`, `README_en.md`, `README-en.md`, `docs/README.en.md`, and preferring English root `README.en.md` over a non-English `.antigravity-plugin/README.md`).
   - Non-English detection (CJK, Japanese, Korean, Cyrillic, Arabic, Spanish/French/German vs English with emojis/code/urls).
   - Markdown translation preserving fenced code blocks, inline code, and link/image URLs.
   - Graceful fallback when the translation endpoint returns HTTP 429/500, times out, or throws.
   - Full `translatePluginContent` handling of `summary`, `readmeMarkdown`, `skills`, and `agents`.
2. Update `README.md` and `CHANGELOG.md` (and `package.json` version if appropriate — check consistency) following `AGENTS.md` documentation rules (end-user friendly, targeted, zero historical references, sales appropriate).
3. Run `npm test` and write logs to `Logs/test-results.log`.
4. Save final summary artifact to `.artifacts/2026-12-13_readme-en-and-translation-summary.md`.

---

## Edge Cases & Guardrails
- **Code/URL corruption:** Fenced code blocks are never sent to translation; inline code and URLs use alphanumeric placeholders with integrity checks and fallback to original prose if restoration fails.
- **False positives on English READMEs:** Non-ASCII symbols (`—`, `•`, `✓`, emojis) and isolated foreign words/names inside a predominantly English README do not trigger translation.
- **Rate limits & network failures:** Any HTTP error, invalid JSON payload, or timeout logs a concise warning and preserves the original text so crawling never fails or drops plugins.
- **Schema compliance:** `summary` remains `<= 240` chars in `detailDoc` (`<= 200` in `index-v2.json`), `readmeMarkdown` stays within `maxReadmeBytes` (32 KB), and `skills`/`agents` descriptions remain `<= 240` chars.
