# Plan: Full Card Descriptions, Unclipped 2-Row Pills & Clickable Author Filter

- **Date:** 2026-12-10
- **Status:** In Progress

## Goal
1. Prevent vertical clipping of the second row of card pills caused by a tight fixed `max-height` in CSS.
2. Render full plugin descriptions directly on cards without line-clamping or a "Read more" toggle.
3. Make the author name in each card subtitle clickable to filter the catalog by that exact author (with URL query sync and an active filter badge).

## Steps
1. Update `site/drawer.css`, `site/render.js`, `site/filters.js`, `site/catalog.js`, and `site/app.js`.
2. Update `tests/site-filters.test.mjs`, `tests/site-render-drawer.test.mjs`, and `tests/npm-and-ranking.test.mjs`.
3. Bump `package.json` (`2.0.3`), update `CHANGELOG.md`, and run `npm test`.
