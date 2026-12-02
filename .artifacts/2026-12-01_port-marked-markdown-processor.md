# Plan: Switch Plugin Registry to Plugin's `marked`-Based Markdown Processor

**Date:** 2026-12-01
**Target Repository:** `C:\GitHub\antigravity-plugin-registry`
**Reference Repository:** `c:\GitHub\antigravity-community-marketplace` (`ui/src/markdown.js`, `ui/src/drawer.css`, `package.json`)
**Pipeline Scope:** Full (Code -> Adversarial Audit -> Test Authoring & Audit -> QA & Visual Scrutiny)

## Goal
Replace the custom zero-dependency markdown parser in `C:\GitHub\antigravity-plugin-registry\site\markdown.js` with the `marked`-based GFM markdown processor and styles used in `c:\GitHub\antigravity-community-marketplace`, packaged via a vendored ESM build inside `site/` so GitHub Pages remains zero-build and offline-safe.

## Implementation Phases
1. **Vendor `marked` ESM Dependency (`package.json`, `site/vendor/`):**
   - Install `marked` matching the reference plugin version in `C:\GitHub\antigravity-plugin-registry\package.json` (`package-lock.json`).
   - Vendor the official `marked` ESM artifact under `site/vendor/` (with a deterministic npm sync script in `package.json`) so `site/markdown.js` imports it via a relative ESM path with zero build step and zero external CDN reliance.
2. **Port Markdown Processor & Sanitization (`site/markdown.js`, `site/drawer.js`):**
   - Port the `marked`-based renderer, URL safety (`http:`/`https:`, relative repo path resolution for GitHub links/images, blocking `javascript:`/`data:`/`vbscript:`), raw HTML escaping/sanitization, GFM tables (wrapped in `.md-table-wrap` + `.md-table`), shields/badge detection (`.md-badge-img`), and image styling (`.md-img`) from `c:\GitHub\antigravity-community-marketplace\ui\src\markdown.js`.
   - Ensure `site/drawer.js` passes the required `repoUrl` / `branch` options cleanly into `renderMarkdown`.
3. **Port Markdown Styles (`site/markdown.css`, `site/drawer.css`, `site/responsive.css`):**
   - Port `.md-table-wrap`, `.md-table`, `.md-img`, `.md-badge-img`, `.md-badge-row`, and any updated markdown typography/list/blockquote/code rules from `c:\GitHub\antigravity-community-marketplace\ui\src\drawer.css` into `site/markdown.css` / `site/responsive.css`, ensuring tables and images never cause horizontal overflow on mobile (`320px–720px`).
4. **Documentation (`README.md`, `CHANGELOG.md`):**
   - Update `README.md` / `CHANGELOG.md` as appropriate per `AGENTS.md`.

## Edge Cases & Constraints
1. **XSS & Untrusted Markdown Safety:** Raw HTML tags, inline event handlers, `<script>`, `<iframe>`, `<svg>`, and `javascript:`/`data:`/`vbscript:` URLs in links or images must be safely neutralized/escaped.
2. **GitHub Relative Links & Images:** Relative README image/link paths (e.g., `./assets/demo.png`, `docs/guide.md`) should resolve safely against the plugin's `repoUrl` and `branch`/`ref` (via `raw.githubusercontent.com` for images and `github.com/.../blob/...` for links, matching the plugin), while rejecting path traversal or invalid URLs.
3. **Mobile Table & Image Overflow:** Wide GFM tables must scroll horizontally inside `.md-table-wrap` rather than overflowing the drawer or page viewport.
4. **Zero-Build Static Serving:** `site/index.html` and `site/markdown.js` must load cleanly over any static HTTP server and in Node `node --test`.

## Verification Strategy
- **Stage 2 (`@team-auditor`):** Line-1-to-EOF audit of `site/markdown.js`, `site/markdown.css`, `site/drawer.js`, `site/responsive.css`, `package.json`, and docs.
- **Stage 3a & 3b (`@team-test` + `@team-auditor`):** Update and expand `tests/site-markdown.test.mjs` to cover GFM tables, sanitized images/badges, relative GitHub URL resolution, XSS neutralization, and negative paths, then audit the test suite.
- **Stage 4 & 5 (`@team-qa` + `@team-planner`):** Execute `npm test` (logged to `Logs/test-results.log`) and inspect headless browser screenshots of rendered README tables/badges/images on desktop and mobile drawer viewports.
