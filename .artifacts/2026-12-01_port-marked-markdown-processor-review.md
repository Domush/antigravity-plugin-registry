# Adversarial Audit Review: `marked` Markdown Processor & GA4 Integration

**Date:** 2026-12-01
**Reviewer:** `@team-auditor`
**Scope:** `site/markdown-sanitize.js`, `site/markdown.js`, `site/index.html`, `site/analytics.js`, `site/drawer.js`, `site/markdown.css`, `site/drawer.css`, `package.json`, `scripts/sync-marked.mjs`

## Initial Audit (Pass 1) — `VERDICT: REJECT`
1. **`[DEF-01]` [P0] `site/markdown.js`:** `>\t` tab bypass in `capBlockquoteDepth` and deeply nested lists (`- `, `> - `) caused `RangeError: Maximum call stack size exceeded` inside `marked`.
2. **`[DEF-02]` [P1] `site/markdown.js`:** Raw HTML `<table>` lacked `.md-table-wrap` scroll wrapper.
3. **`[DEF-03]` [P1] `site/markdown.js`:** HTML comments (`<!-- ... -->`) could materialize inner allowed tags like `<img>`.
4. **`[DEF-04]` [P1] `site/markdown.js`:** Self-closing `<a>` attribute slice retained trailing `/` on unquoted URLs.

## Remediation & Re-Audit (Pass 2) — `VERDICT: PASS`
- Extracted sanitization and depth-capping helpers into `site/markdown-sanitize.js` (`416` lines) and streamlined `site/markdown.js` (`222` lines).
- Verified CommonMark 4-column tab stops + combined blockquote/list depth capping (`MAX_CONTAINER_DEPTH = 32`), raw HTML `<table>` `.md-table-wrap` wrapping and EOF closure, linear comment stripping/escaping before tag scanning, and symmetric self-closing attribute slicing.
- Verified `site/vendor/marked.esm.js` SHA-256 matches `node_modules/marked/lib/marked.esm.js` byte-for-byte.
- Verified GA4 (`G-8G4WJTR906`) integration via external `site/analytics.js` (`0` inline scripts).
- Zero remaining `[P0]` or `[P1]` defects.

## Next Steps
- Stage 3a/3b: Update and expand `tests/site-markdown.test.mjs` and `tests/site-render-drawer.test.mjs` (`@team-test` + `@team-auditor`).
- Stage 4/5: Execute `npm test` (logged to `Logs/`) and inspect desktop/mobile rendered README tables, badges, and images in headless Chromium (`@team-qa` + `@team-planner`).
