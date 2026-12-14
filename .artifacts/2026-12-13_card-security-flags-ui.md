# Implementation Plan: Card Security Flag Counts & Critical-Only Threat Pills

**Date:** 2026-12-13

---

## Goal

Update the website and catalog index so plugin cards display non-zero **High** (critical + high) and **Medium** security flag counts alongside the **Risk** badge and **critically high-risk threat pills only**, hiding non-critical capability, `Sidebar UI`, and `API Key / OAuth` pills from cards while retaining full capabilities in filters and detail views.

---

## Implementation Phases

### Phase 1: Catalog Index & Output Validation
1. **`scripts/lib/index-builders.mjs`**:
   - Include `findingCounts` (`{ critical, high, medium, low }`) in `buildV2IndexEntry(detailDoc).security` so cards have accurate counts directly from `index-v2.json`.
   - Update `selectIndexCapabilities` to prioritize critical threat capabilities (`credential_access`, `prompt_injection_suspect`, `runs_shell_hooks`, `unpinned_remote_runtime`, `dynamic_code_exec`) first while still preserving `prompt_rules_only` so the surface filter continues to work.
2. **`scripts/lib/output-validators.mjs` & `scripts/validate-output.mjs`**:
   - Validate `p.security.findingCounts` in `validateV2Index` when present (requiring non-negative integers for `critical`, `high`, `medium`, `low`), and verify parity with `detailDoc.securityReport.findingCounts` in `validate-output.mjs`.

### Phase 2: Card & Plugin Page UI Rendering
1. **`site/render.js`**:
   - Define `CRITICAL_CARD_CAPABILITIES` (`credential_access`, `prompt_injection_suspect`, `runs_shell_hooks`, `unpinned_remote_runtime`, `dynamic_code_exec`).
   - Add a shared helper `renderCardSecurityPills(p, { pluginHref, maxPills })` (reused by both `renderCard` and `seo-templates.mjs` or `renderSecurityFlagCountBadges`):
     - Always emit the `Risk: <tier>` badge linking/opening `#audit`.
     - Compute `highTotal = critical + high` and `medTotal = medium`.
     - Emit `<N> High` (`.risk-high`) when `highTotal > 0` (with tooltip noting exact `critical` / `high` breakdown) and `<M> Med` (`.risk-elevated`) when `medTotal > 0`, linking/opening `#audit`.
     - Emit only capabilities present in `CRITICAL_CARD_CAPABILITIES` (styled with `.risk-high` / `.badge-threat`), capped at `MAX_CARD_PILLS = 6`.
     - Remove `Sidebar UI`, `API Key / OAuth`, and non-critical capability pills from `renderCard`.
2. **`scripts/lib/seo-templates.mjs`**:
   - Keep the per-plugin page hero pill row consistent by also displaying non-zero `N High` and `M Med` flag count badges linking to `#audit`, while keeping the full Capabilities & Components list in `#install`.
3. **`site/drawer.css`**:
   - Ensure `.badge` count pills (`a.badge` / `button.badge`) have crisp spacing and numeric alignment (`font-variant-numeric: tabular-nums`).

### Phase 3: Verification & Documentation
1. Update `tests/site-render-drawer.test.mjs`, `tests/validate-output.test.mjs`, and `tests/npm-and-ranking.test.mjs` / `tests/build-site.test.mjs` to cover `findingCounts` in `index-v2.json`, parity validation, critical-only card pills, non-zero High/Med count pills, and hidden zero-count/non-critical pills.
2. Run `npm test` and write results to `Logs/test-results.log`.
3. Update `README.md`, `CHANGELOG.md`, `package.json` (`2.0.7`), and write review/summary artifacts.
