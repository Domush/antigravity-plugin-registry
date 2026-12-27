# Changelog

All notable changes to `agy-plugin-registry` will be documented in this file.

## [2.0.14] - 2026-12-27

### Improved
- **Leaner Catalog Index for Faster Growth:** Streamlined `index-v2.json` entries by trimming duplicate topic noise tags, capping index summaries cleanly (with full summaries, tags, and avatars preserved on per-plugin detail pages), and letting the web portal derive author avatars directly from GitHub—cutting catalog size by ~17.5% (~152 KB) with full client compatibility.
- **Resilient Issue-Ops Submissions:** Updated the automated submission workflow to process plugin submission issues even if they are opened without the submission label or labeled later.

## [2.0.13] - 2026-12-27

### Improved
- **Compact Header & Interactive Stat Cards:** Redesigned the hero header into a balanced side-by-side layout that reclaims wasted vertical and horizontal space across desktop and mobile screens. The **Plugins**, **Low Risk**, and **Sidebar UI** stat cards are now clickable to reset or switch filters instantly (**Low Risk** and **Sidebar UI** toggles clear each other cleanly), and the **Tamper Check** card clearly explains cryptographic catalog signature verification on hover and click.
- **Safer Recommended Ranking & Tracking Detection:** Rebalanced the **Recommended** sort algorithm to factor in security finding counts (without triple-counting standard shell hooks), minified or obfuscated code, third-party analytics and tracking endpoints, and smoother update recency decay so cleaner, well-maintained plugins rise naturally to the top.
- **Highlighted Official Companion Plugin:** Pins and visually highlights **Community Plugins** at the top of the **Recommended** sort, and marks all official `@EverythingAntigravity` plugins with an **Official @EverythingAntigravity plugin** badge and ranking boost.

## [2.0.12] - 2026-12-14

### Improved
- **Reliable Issue-Ops Submission Reports:** Updated the automated plugin submission workflow to read full release provenance, sidebar UI metadata, and security audit findings from per-plugin catalog details so submission issues close cleanly with complete audit summaries and publish automatically.

## [2.0.11] - 2026-12-14

### Improved
- **Linear-Time Context Scanning & Re-Enabled Auto-Translation:** Eliminated catastrophic regex backtracking on dense backslash sequences inside bundled scripts so full-catalog Semgrep AST analysis completes rapidly across large repositories, and restored automatic non-English summary and README translation across the registry pipeline.

## [2.0.10] - 2026-12-14

### Improved
- **Streamlined Catalog Crawling:** Disabled automatic inline translation by default while retaining English README prioritization so full-catalog scans run quickly and reliably across every repository.

## [2.0.9] - 2026-12-13

### Improved
- **Resilient Timeout Guardrails & Graceful Large-Catalog Checkpointing:** Bounded network fetches, archive extraction streams, per-plugin processing watchdogs, translation rate-limit protection, and crawl time budgets so full-catalog security upgrades finish reliably and persist completed progress cleanly without stalled workers.

## [2.0.8] - 2026-12-13

### Added
- **English README Discovery & Automatic Translation:** Prioritizes English README files (`README.en.md`, `README_en.md`, `README-en.md`, `.antigravity-plugin/README.en.md`, and `docs/README.en.md`) in multilingual repositories and automatically translates non-English plugin summaries, documentation, and skill or agent descriptions into English while preserving code blocks and links.

## [2.0.7] - 2026-12-13

### Improved
- **Clearer Plugin Card Security Signals:** Displays non-zero high and medium security flag counts alongside risk badges, critical threat indicators, verified npm package badges, and credential badges directly on plugin cards and plugin pages so critical security posture stands out at a glance.

## [2.0.6] - 2026-12-13

### Improved
- **Context-Aware Security Auditing:** Refined static code and prompt scanning to accurately distinguish legitimate plugin patterns—such as local loopback and sidecar UI requests, standalone CLI setup utilities, regex and database operations, code comments, help text, and defensive security rules—from genuine runtime security risks.

## [2.0.5] - 2026-12-13

### Added
- **Everything Antigravity Branding & YouTube Channel Integration:** Prominently showcases the registry as a product of Everything Antigravity across the header, hero banner, per-plugin pages, and footer, with direct links and an invitation to watch 60-second plugin reviews, Antigravity 2.0 news, and how-to guides on the `@EverythingAntigravity` YouTube channel.

## [2.0.4] - 2026-12-10

### Improved
- **Batched Release Discovery & Transient Error Protection:** Resolves repository releases and default-branch commits in batched GitHub GraphQL queries (cutting API usage by ~98%) and retains existing valid catalog entries if an upstream repository encounters a transient network or rate-limit error.

## [2.0.3] - 2026-12-10

### Improved
- **Cleaner Plugin Cards & Author Filtering:** Displays full plugin descriptions directly without a Read more toggle, allows card titles to wrap cleanly across two lines, prevents bottom-row capability pills from clipping vertically, and lets you click any author name to filter the catalog by that author.

## [2.0.2] - 2026-12-10

### Fixed
- **SHA-256 Git Commit Support:** Accepts both 40-character SHA-1 and 64-character SHA-256 Git commit hashes during release resolution and schema validation.

## [2.0.1] - 2026-12-10

### Improved
- **Faster Parallel Scans & Incremental npm Backfill:** Runs repository scans concurrently with an extended workflow timeout and automatically backfills verified npm package stats on incremental runs without requiring full security rescans.

## [2.0.0] - 2026-12-10

### Added
- **Recommended Ranking & npm Package Insights:** Introduces a balanced **Recommended** default sort order combining repository stars, recent maintenance activity, security posture, interface completeness, and verified npm package popularity, along with an **On npm** filter to spotlight plugins published on npm.
- **Compact Catalog Format & Legacy Update Support:** Publishes a streamlined catalog index paired with self-contained per-plugin detail pages so the catalog stays fast and compact as hundreds more plugins are indexed, while directing earlier marketplace clients to update seamlessly.

### Improved
- **Richer Plugin Card Badges:** Expands capability badges on plugin cards up to six pills cleanly constrained to two rows for a balanced, scannable layout.

## [1.0.5] - 2026-12-06

### Added
- **Dedicated Per-Plugin Pages & Search Discovery:** Added static per-plugin web pages with clean shareable URLs, an automatic XML sitemap, search crawler directives, social preview cards, rich structured metadata, and multi-size browser and mobile favicons so plugins are fast to load and easy to discover on search engines.

## [1.0.4] - 2026-12-01

### Added
- **Portal Usage Analytics:** Added Google Analytics integration to the registry web portal to help measure catalog visits and plugin discovery engagement.

### Improved
- **Rich README Rendering (Images, Badges & Tables):** Plugin READMEs and release notes display formatted tables, status badges, task lists, nested lists, and verified images with strict sanitization and smooth horizontal table scrolling on mobile screens.

## [1.0.3] - 2026-12-01

### Improved
- **Single-Row Card Actions:** Refined card footer spacing with a concise **Details** button so **Details**, **Copy CLI**, and **GitHub** stay cleanly aligned on a single row across desktop and mobile screens.
- **README-First Plugin Details:** Positioned **README & Notes** as the leftmost tab and default view when opening any plugin's details drawer so documentation is immediately visible.

## [1.0.2] - 2026-12-01

### Improved
- **Mobile-Friendly Collapsible Filter Bar:** Keeps plugin cards immediately visible on phones and narrow screens by placing category, surface, risk, credential, and sort controls inside an expandable filter panel with an active filter count badge.
- **Refreshed Brand Header & Card Polish:** Added the Community Plugins icon and gradient header typography, clearer card titles, expandable descriptions with a Read more toggle, crisp star bookmark icons, and helpful control tooltips.
- **Streamlined Detail Drawer Navigation:** Placed a Back button at the top-left of the plugin detail drawer for comfortable mobile navigation and kept rapid plugin selections responsive and in sync.

## [1.0.1] - 2026-11-27

### Added
- **Expanded Plugin Discovery:** Added `antigravity-plugin` alongside `agy-plugin` across automated repository discovery, tag filtering, Issue-Ops submission validation, web portal copy, and author documentation.

## [1.0.0] - 2026-11-27

### Added
- **Automated Registry & Security Pipeline:** Scheduled and Issue-Ops GitHub plugin discovery, deterministic tree hashing, multi-layer static and AST security auditing, Ed25519 catalog signing, and GitHub Pages web portal publishing.
