# Plan: Port Plugin Style, Layout & Text Updates and Add Mobile Filter Toggle

**Date:** 2026-12-01
**Target Repository:** `C:\GitHub\antigravity-plugin-registry`
**Reference Repository:** `c:\GitHub\antigravity-community-marketplace`
**Pipeline Scope:** Full (Implementation -> Adversarial Code Audit -> Test Authoring & Audit -> QA & Visual Scrutiny)

## Goal
Port the recent style, layout, and textual improvements from `antigravity-community-marketplace` (`v1.0.3`–`v1.0.8`) into the `antigravity-plugin-registry` static web portal (`site/`), and replace the permanently expanded sticky filter controls on mobile viewports with a compact collapsible hamburger/filter toggle bar so filters no longer occupy half the mobile screen.

## Implementation Phases

### Phase 1: Brand Header, Typography & Textual Polish (`site/icon.svg`, `site/index.html`, `site/styles.css`, `site/render.js`)
- Port `icon.svg` to `site/icon.svg` and integrate `.brand-icon` + gradient `.brand-title` typography into `.site-header` while maintaining a compact wrapping header on narrow mobile viewports (`<= 520px`).
- Port applicable textual, copy, and tooltip improvements (`title` attributes on controls, tabs, and badges) from the marketplace plugin, keeping registry-specific web portal context accurate.
- Upgrade card typography (`15.5px`, `font-weight: 650`, `line-height: 1.25`), vibrant indigo `.btn-details` styling, crisp inline SVG icons where applicable, and expandable card descriptions (`Read more` / `Show less` toggle for descriptions exceeding 95 characters).

### Phase 2: Mobile Collapsible Filter Bar & Responsive Layout (`site/index.html`, `site/styles.css`, `site/app.js`)
- Restructure `.controls-inner` into:
  - `.controls-row`: `#search-input`, mobile `#btn-toggle-filters` (hamburger/filter SVG icon, `Filters` label, active count `(N)` when filters are active, `.is-active` styling, `aria-expanded`, `aria-controls="filter-drawer"`), and `#btn-clear-filters`.
  - `#filter-drawer.filter-drawer`: houses `#filter-category`, `#filter-surface`, `#filter-risk`, `#sort-select`, and `#chk-no-creds`.
- Desktop (`> 720px`): Keep `#filter-drawer` visible inline and hide `#btn-toggle-filters` so desktop ergonomics remain unchanged.
- Mobile (`<= 720px`): Show `#btn-toggle-filters` and collapse `#filter-drawer` by default (`state.filtersOpen = false`), expanding cleanly in place in a 2-column / 1-column grid when toggled open.
- Update `site/app.js` to manage `state.filtersOpen`, active filter count indicators (including when hydrated from URL query params), `/` search focus shortcut, and `Escape` dismissal of an open mobile filter drawer without conflicting with the detail drawer.
- Fix `.plugin-grid` minimum column width to `minmax(min(280px, 100%), 1fr)` and ensure `.site-nav` wraps cleanly on `< 360px` viewports.

### Phase 3: Drawer Ergonomics & Async Race Guard (`site/app.js`, `site/render.js`, `site/drawer.css`)
- Port the `drawerSeq` sequence guard into `openDrawer` to prevent stale async detail responses from overwriting newer drawer selections.
- Add a top-left `← Back` button inside `.drawer-head` for streamlined narrow/mobile dismissal and polish mobile drawer spacing.
- Keep `site/markdown.js` zero-dependency and compliant with existing markdown safety tests (no `<img>` emission).

### Phase 4: Documentation (`README.md`, `CHANGELOG.md`)
- Update `README.md` and `CHANGELOG.md` with end-user-friendly, positively framed descriptions of the visual polish and mobile filter experience, following `AGENTS.md` documentation rules.

## Edge Cases & Constraints
1. **URL Deep-Linked Filters on Mobile:** Opening a shared URL with `?cat=...&surface=...&risk=...&nocreds=1` on mobile when the drawer is closed must clearly indicate active filters on `#btn-toggle-filters` (`Filters (N)` + `.is-active`) and keep Reset accessible.
2. **Keyboard & Accessibility:** `aria-expanded` and `aria-controls` must stay synchronized with `state.filtersOpen` and desktop/mobile state; `Escape` closes an open detail drawer first or the mobile filter drawer if open.
3. **Zero-Dependency Markdown:** Preserve `site/markdown.js` constraints verified by `tests/site-markdown.test.mjs`.
4. **Overflow Prevention:** Viewports down to `320px` width must have zero horizontal page overflow.

## Verification Strategy
1. **Stage 2 (Adversarial Code Audit):** Fresh `@team-auditor` line-1-to-EOF review of all modified/created files in `C:\GitHub\antigravity-plugin-registry`.
2. **Stage 3 (Tests & Test Audit):** `@team-test` authors unit/DOM-logic tests under `tests/` covering filter drawer state, active filter count calculation, URL hydration with collapsed filters, `drawerSeq` guard behavior, and expandable description toggling; fresh `@team-auditor` audits the test suite.
3. **Stage 4 (QA Execution & Visual Capture):** Fresh `@team-qa` runs `npm test` (writing output to `Logs/`), checks `scripts/validate-output.mjs` if applicable, serves `site/` locally, and captures desktop (`1280x800`) and mobile (`375x812`) screenshots (collapsed filters, expanded filters, and detail drawer) for visual inspection.
4. **Stage 5 (Final Scrutiny):** `@team-planner` inspects test logs and desktop/mobile screenshots via `read_file` before writing the final summary artifact.
