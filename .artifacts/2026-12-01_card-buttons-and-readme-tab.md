# Plan: Single-Line Card Footer Buttons & Default Leftmost README Tab

**Date:** 2026-12-01
**Target Repository:** `C:\GitHub\antigravity-plugin-registry`
**Pipeline Scope:** Code + Adversarial Audit (`only code and audit`)

## Goal
Prevent unnecessary wrapping in plugin card footers, shorten the primary card CTA label to `"Details"`, reorder the detail drawer tabs so the README tab is leftmost, and make the README tab the default active tab when opening a plugin.

## Implementation Steps
1. **Card Button Wording & Single-Row Footer (`site/render.js`, `site/drawer.css`, `site/styles.css`):**
   - Change the primary card CTA label from `"Audit & Install"` to `"Details"`.
   - Update `.card-foot`, `.card-actions`, and `.link-btn` / `.btn` spacing and `white-space: nowrap` rules so `"Details"`, `"Copy CLI"`, and `"GitHub ↗"` fit cleanly on a single horizontal row without wrapping onto two lines or splitting `"GitHub ↗"`.
2. **Default Leftmost README Tab (`site/drawer.js`, `site/app.js`):**
   - Reorder `.drawer-tabs` in `site/drawer.js` so the README tab is the leftmost tab (`README & Notes`, `Install & Overview`, `Security Audit (...)`).
   - Update initial `state.drawer.tab` and `openDrawer` default tab in `site/app.js` to `"readme"`.
3. **Existing Tests & Documentation Sync (`tests/site-render-drawer.test.mjs`, `README.md`, `CHANGELOG.md`):**
   - Update any existing test assertions impacted by the `"Details"` button wording or leftmost/default `"readme"` tab, and run `npm test` to ensure 100% pass.
   - Update `README.md` / `CHANGELOG.md` if needed per `AGENTS.md`.

## Verification Strategy
- Stage 1 (`@team-coder`): Implement changes, verify `node --check` and `npm test`.
- Stage 2 (`@team-auditor`): Fresh adversarial line-1-to-EOF audit of all touched files.
