# Everything Antigravity Branding & YouTube Channel Integration Plan

**Date:** 2026-12-13  
**Repository:** `antigravity-plugin-registry`  
**Channel:** `https://www.youtube.com/@EverythingAntigravity` (`@EverythingAntigravity`)

## Goal

Update the Antigravity Community Plugin Registry website (`site/`) and static SEO generator (`scripts/build-site.mjs`, `scripts/lib/seo-builder.mjs`, `scripts/lib/seo-templates.mjs`) to prominently display that the registry is a product of **Everything Antigravity**, link directly to the `@EverythingAntigravity` YouTube channel across navigation, hero, per-plugin pages, and footers, and invite visitors to explore 60-second plugin reviews, Antigravity 2.0 news, and step-by-step how-to guides.

## Implementation Steps

1. **Brand Asset**
   - Add `site/everything-antigravity-logo.png` (512x512 transparent `AGY` periodic-table tile PNG) so the Everything Antigravity identity renders crisply across the homepage and static plugin pages.
2. **Homepage & Client Navigation (`site/index.html`, `site/app.js`)**
   - Add a **YouTube** action button in `.nav-actions` linking to `https://www.youtube.com/@EverythingAntigravity`.
   - Add an **Everything Antigravity** product badge (`A product of Everything Antigravity`) at the top of the hero section and an inviting channel callout card highlighting **News • How-Tos • 60-Second Plugin Reviews** with a **Check Out the Channel** CTA.
   - Update JSON-LD `WebSite` metadata with `publisher` (`Everything Antigravity`) and update the footer text and links to credit Everything Antigravity and link to the YouTube channel.
3. **Static SEO Templates & Builder (`scripts/lib/seo-builder.mjs`, `scripts/lib/seo-templates.mjs`)**
   - Export `EVERYTHING_ANTIGRAVITY_YOUTUBE_URL` and update `prerenderIndexHtml`, `renderPluginPageHtml`, and `renderNotFoundHtml` so pre-rendered homepage, every per-plugin static HTML page, and the 404 page include the Everything Antigravity branding, YouTube channel link, and invitation callout.
4. **Styles & Responsive Layout (`site/styles.css`, `site/responsive.css`)**
   - Add light/dark theme-compatible styling for `.brand-product-pill`, `.btn-youtube`, and `.channel-callout` using Everything Antigravity accents (`#0D1526`, `#243452`, `#38B6FF`, `#2ED59B`) with clean mobile wrapping.
5. **Documentation, Tests & Verification**
   - Update `package.json`, `README.md`, `CHANGELOG.md`, and `tests/build-site.test.mjs`.
   - Run `npm test` (writing output to `Logs/`) and verify `buildSiteDist` output.

## Edge Cases & Guardrails
- Preserve all existing element IDs (`#link-submit-plugin`, `#link-install-client`, `#link-registry-repo`, `#brand-reset`, `#stat-*`) and SEO test selectors.
- Ensure relative asset paths work identically at the site root (`./everything-antigravity-logo.png`) and on 3-level nested plugin pages (`../../../everything-antigravity-logo.png`).
- Use `rel="noopener noreferrer"` and `target="_blank"` on all external YouTube links.
