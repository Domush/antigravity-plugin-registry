import {
  fetchVerifiedPluginDetail,
  filterAndSortPlugins,
  loadVerifiedRegistry,
} from "./catalog.js";
import { applyTheme, copyText, loadJsonStorage } from "./dom-utils.js";
import { renderDrawerContent } from "./drawer.js";
import {
  buildFilterSearchParams,
  buildPluginPath,
  createSequenceGuard,
  formatFilterToggleLabel,
  getActiveFilterCount,
  hasActiveResettableFilters,
  parseFilterParams,
  parsePluginPath,
} from "./filters.js";
import {
  bindHeroStatEvents,
  renderAlertsHtml,
  renderStats,
  syncStatCardStates,
} from "./hero-stats.js";
import {
  clampCardPillRows,
  esc,
  populateCategories,
  renderCard,
  swapBrokenIcon,
} from "./render.js";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const REGISTRY_GITHUB_REPO = "https://github.com/Domush/antigravity-plugin-registry";
const CLIENT_PLUGIN_REPO = "https://github.com/Domush/antigravity-community-marketplace";
const EVERYTHING_ANTIGRAVITY_YOUTUBE_URL = "https://www.youtube.com/@EverythingAntigravity";
const SITE_BASE_URL = new URL("./", import.meta.url);
const SITE_BASE_PATH = SITE_BASE_URL.pathname;
const DEFAULT_TITLE = document.title;
const CANONICAL_LINK = document.querySelector('link[rel="canonical"]');
const DEFAULT_CANONICAL_HREF = CANONICAL_LINK ? CANONICAL_LINK.getAttribute("href") || "" : "";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const STORAGE_BOOKMARKS = "agy_web_bookmarks_v1";
const STORAGE_THEME = "agy_web_theme_v1";

const state = {
  index: { plugins: [], generatedAt: null },
  sigStatus: "Checking...",
  sigState: "pending", // "verified" | "unconfigured" | "unsupported" | "invalid"
  sigKeyId: "",
  sigSignedAt: "",
  sigWarning: "",
  sigInfoOpen: false,
  bookmarks: new Set(loadJsonStorage(STORAGE_BOOKMARKS, [])),
  bookmarksOnly: false,
  filtersOpen: false,
  error: "",

  // URL-synced filters
  q: "",
  author: "",
  cat: "all",
  surface: "all",
  risk: "all",
  sort: "default",
  noCreds: false,
  npmOnly: false,

  // Drawer state
  drawer: {
    open: false,
    pluginId: null,
    tab: "readme", // "readme" | "install" | "audit"
    loading: false,
    detail: null,
    error: null,
  },
  detailCache: new Map(),
};

const drawerGuard = createSequenceGuard();

// ---------------------------------------------------------------------------
// URL State Sync (Shareable Filtered Views & Deep-Linked Plugin Drawers)
// ---------------------------------------------------------------------------
function updateHeadForPlugin(plugin) {
  if (plugin) {
    document.title = `${plugin.name} — Antigravity Community Plugin Registry`;
    const pluginPath = buildPluginPath(plugin.id);
    if (CANONICAL_LINK && pluginPath) {
      CANONICAL_LINK.setAttribute("href", new URL(pluginPath, SITE_BASE_URL).href);
    }
  } else {
    document.title = DEFAULT_TITLE;
    if (CANONICAL_LINK && DEFAULT_CANONICAL_HREF) {
      CANONICAL_LINK.setAttribute("href", DEFAULT_CANONICAL_HREF);
    }
  }
}

function readUrlState() {
  const parsed = parseFilterParams(window.location.search);
  state.q = parsed.q;
  state.author = parsed.author;
  state.cat = parsed.cat;
  state.surface = parsed.surface;
  state.risk = parsed.risk;
  state.sort = parsed.sort;
  state.noCreds = parsed.noCreds;
  state.npmOnly = parsed.npmOnly;
  state.bookmarksOnly = parsed.bookmarksOnly;

  document.getElementById("search-input").value = state.q;
  const catSelect = document.getElementById("filter-category");
  if (catSelect.options.length > 1) {
    const hasCat = [...catSelect.options].some((opt) => opt.value === state.cat);
    catSelect.value = hasCat ? state.cat : "all";
    if (!hasCat) state.cat = "all";
  }
  document.getElementById("filter-surface").value = state.surface;
  document.getElementById("filter-risk").value = state.risk;
  document.getElementById("sort-select").value = state.sort;
  document.getElementById("chk-no-creds").checked = state.noCreds;
  document.getElementById("chk-npm-only").checked = state.npmOnly;

  return parsePluginPath(window.location.pathname, SITE_BASE_PATH);
}

function syncUrlState({ push = false } = {}) {
  const pluginPath =
    state.drawer?.open && state.drawer?.pluginId ? buildPluginPath(state.drawer.pluginId) : "";
  let nextUrl;
  if (pluginPath) {
    nextUrl = `${SITE_BASE_PATH}${pluginPath}`;
  } else {
    const params = buildFilterSearchParams(state);
    const qs = params.toString();
    nextUrl = qs ? `${SITE_BASE_PATH}?${qs}` : SITE_BASE_PATH;
  }
  if (push) window.history.pushState(null, "", nextUrl);
  else window.history.replaceState(null, "", nextUrl);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function updateFilterControls() {
  const activeCount = getActiveFilterCount(state);
  const toggleBtn = document.getElementById("btn-toggle-filters");
  const labelEl = document.getElementById("filter-toggle-label");
  const drawerEl = document.getElementById("filter-drawer");
  const clearBtn = document.getElementById("btn-clear-filters");

  if (labelEl) {
    labelEl.textContent = formatFilterToggleLabel(activeCount);
  }
  if (toggleBtn) {
    toggleBtn.setAttribute("aria-expanded", String(Boolean(state.filtersOpen)));
    toggleBtn.classList.toggle("is-active", Boolean(state.filtersOpen || activeCount > 0));
    toggleBtn.title =
      activeCount > 0
        ? `Show or hide filters (${activeCount} active)`
        : "Show or hide category, surface, risk, and sort filters";
  }
  if (drawerEl) {
    drawerEl.classList.toggle("is-open", Boolean(state.filtersOpen));
  }
  if (clearBtn) {
    clearBtn.hidden = !hasActiveResettableFilters(state);
  }
  syncStatCardStates(state, hasActiveResettableFilters(state));
}

function render() {
  const alertsEl = document.getElementById("site-alerts");
  alertsEl.innerHTML = renderAlertsHtml(state);

  document.getElementById("bookmark-count").textContent = String(state.bookmarks.size);
  document.getElementById("btn-bookmarks").setAttribute("aria-pressed", String(state.bookmarksOnly));

  updateFilterControls();

  const filtered = filterAndSortPlugins(state);
  const total = (state.index.plugins || []).length;
  document.getElementById("results-count").textContent =
    `Showing ${filtered.length} of ${total} plugin${total === 1 ? "" : "s"}`;

  const activeHintEl = document.getElementById("active-filter-hint");
  if (activeHintEl) {
    const activeCount = getActiveFilterCount(state);
    const parts = [];
    if (state.author) {
      parts.push(
        `<button type="button" class="badge badge-accent author-chip" data-clear-author title="Clear author filter">Author: ${esc(state.author)} &times;</button>`
      );
    }
    if (activeCount > 0) {
      parts.push(`${activeCount} filter${activeCount === 1 ? "" : "s"} active`);
    }
    activeHintEl.innerHTML = parts.join(" ");
  }

  const grid = document.getElementById("plugin-grid");
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state">No plugins match your current search and filters.</div>`;
  } else {
    grid.innerHTML = filtered
      .map((p) => renderCard(p, state, { basePrefix: SITE_BASE_PATH }))
      .join("");
    clampCardPillRows(grid);
  }
}

function renderDrawer() {
  renderDrawerContent(state, {
    registryGithubRepo: REGISTRY_GITHUB_REPO,
    clientPluginRepo: CLIENT_PLUGIN_REPO,
    siteBaseUrl: SITE_BASE_URL.href,
  });
}

// ---------------------------------------------------------------------------
// Slide-Over Drawer Lifecycle
// ---------------------------------------------------------------------------
async function openDrawer(pluginId, { pushHistory = true, tab = "readme" } = {}) {
  const plugin = (state.index.plugins || []).find(
    (p) => p.id.toLowerCase() === pluginId.toLowerCase()
  );
  if (!plugin) return;

  const seq = drawerGuard.next();
  state.drawer = {
    open: true,
    pluginId: plugin.id,
    tab,
    loading: true,
    detail: null,
    error: null,
  };
  syncUrlState({ push: pushHistory });
  updateHeadForPlugin(plugin);

  document.getElementById("drawer-backdrop").hidden = false;
  const drawerEl = document.getElementById("detail-drawer");
  drawerEl.classList.add("is-open");
  drawerEl.setAttribute("aria-hidden", "false");
  renderDrawer();

  try {
    const detail = await fetchVerifiedPluginDetail(plugin, state.detailCache);
    if (!drawerGuard.isCurrent(seq) || !state.drawer.open) return;
    state.drawer.detail = detail;
  } catch (err) {
    if (!drawerGuard.isCurrent(seq) || !state.drawer.open) return;
    state.drawer.error = err?.message || String(err);
  } finally {
    if (drawerGuard.isCurrent(seq) && state.drawer.open) {
      state.drawer.loading = false;
      renderDrawer();
    }
  }
}

function closeDrawer() {
  drawerGuard.invalidate();
  state.drawer.open = false;
  state.drawer.pluginId = null;
  document.getElementById("drawer-backdrop").hidden = true;
  const drawerEl = document.getElementById("detail-drawer");
  drawerEl.classList.remove("is-open");
  drawerEl.setAttribute("aria-hidden", "true");
  updateHeadForPlugin(null);
  syncUrlState({ push: false });
}

// ---------------------------------------------------------------------------
// Events & Boot
// ---------------------------------------------------------------------------
function bindEvents() {
  document.getElementById("link-submit-plugin").href =
    `${REGISTRY_GITHUB_REPO}/issues/new?template=submit-plugin.yml`;
  document.getElementById("link-install-client").href = CLIENT_PLUGIN_REPO;
  document.getElementById("link-registry-repo").href = REGISTRY_GITHUB_REPO;
  for (const ytId of ["link-youtube-channel", "link-channel-cta", "link-footer-youtube"]) {
    const el = document.getElementById(ytId);
    if (el) el.href = EVERYTHING_ANTIGRAVITY_YOUTUBE_URL;
  }

  const updateFilter = (fn) => {
    fn();
    syncUrlState({ push: false });
    render();
  };

  document.getElementById("search-input").addEventListener("input", (e) =>
    updateFilter(() => { state.q = e.target.value; })
  );
  document.getElementById("filter-category").addEventListener("change", (e) =>
    updateFilter(() => { state.cat = e.target.value; })
  );
  document.getElementById("filter-surface").addEventListener("change", (e) =>
    updateFilter(() => { state.surface = e.target.value; })
  );
  document.getElementById("filter-risk").addEventListener("change", (e) =>
    updateFilter(() => { state.risk = e.target.value; })
  );
  document.getElementById("sort-select").addEventListener("change", (e) =>
    updateFilter(() => { state.sort = e.target.value; })
  );
  document.getElementById("chk-no-creds").addEventListener("change", (e) =>
    updateFilter(() => { state.noCreds = e.target.checked; })
  );
  document.getElementById("chk-npm-only").addEventListener("change", (e) =>
    updateFilter(() => { state.npmOnly = e.target.checked; })
  );
  document.getElementById("btn-bookmarks").addEventListener("click", () =>
    updateFilter(() => { state.bookmarksOnly = !state.bookmarksOnly; })
  );

  document.getElementById("btn-toggle-filters").addEventListener("click", () => {
    state.filtersOpen = !state.filtersOpen;
    updateFilterControls();
  });

  const resetAll = () => {
    state.q = "";
    state.author = "";
    state.cat = "all";
    state.surface = "all";
    state.risk = "all";
    state.sort = "default";
    state.noCreds = false;
    state.npmOnly = false;
    state.bookmarksOnly = false;
    document.getElementById("search-input").value = "";
    document.getElementById("filter-category").value = "all";
    document.getElementById("filter-surface").value = "all";
    document.getElementById("filter-risk").value = "all";
    document.getElementById("sort-select").value = "default";
    document.getElementById("chk-no-creds").checked = false;
    document.getElementById("chk-npm-only").checked = false;
    syncUrlState({ push: false });
    render();
  };

  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      clampCardPillRows(document.getElementById("plugin-grid"));
    });
  });

  document.getElementById("btn-clear-filters").addEventListener("click", resetAll);
  bindHeroStatEvents({ state, updateFilter, resetAll, render });
  document.getElementById("brand-reset").addEventListener("click", (e) => {
    e.preventDefault();
    closeDrawer();
    resetAll();
  });

  // Theme toggle
  applyTheme(localStorage.getItem(STORAGE_THEME) || "");
  document.getElementById("btn-theme").addEventListener("click", () => {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const current = document.documentElement.dataset.theme || (prefersDark ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    localStorage.setItem(STORAGE_THEME, next);
    applyTheme(next);
  });

  // Delegated grid & drawer actions + CSP-safe image error fallbacks
  const gridEl = document.getElementById("plugin-grid");
  const drawerEl = document.getElementById("detail-drawer");
  gridEl.addEventListener("error", swapBrokenIcon, true);
  drawerEl.addEventListener("error", swapBrokenIcon, true);

  const activeHintEl = document.getElementById("active-filter-hint");
  if (activeHintEl) {
    activeHintEl.addEventListener("click", (e) => {
      const clearAuthorBtn = e.target.closest("[data-clear-author]");
      if (!clearAuthorBtn) return;
      updateFilter(() => { state.author = ""; });
    });
  }

  gridEl.addEventListener("click", (e) => {
    const el = e.target.closest("[data-open-plugin], [data-bookmark], [data-copy], [data-filter-author]");
    if (!el) return;
    if (el.dataset.openPlugin) {
      if (
        el.tagName === "A" &&
        (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
      ) {
        return;
      }
      e.preventDefault();
      const requestedTab = el.dataset.openTab;
      const tab = requestedTab === "install" || requestedTab === "audit" ? requestedTab : "readme";
      openDrawer(el.dataset.openPlugin, { tab });
    } else if (el.dataset.filterAuthor) {
      const clickedAuthor = el.dataset.filterAuthor.trim();
      updateFilter(() => {
        state.author =
          state.author.trim().toLowerCase() === clickedAuthor.toLowerCase() ? "" : clickedAuthor;
      });
    } else if (el.dataset.bookmark) {
      const id = el.dataset.bookmark;
      if (state.bookmarks.has(id)) state.bookmarks.delete(id);
      else state.bookmarks.add(id);
      localStorage.setItem(STORAGE_BOOKMARKS, JSON.stringify([...state.bookmarks]));
      render();
    } else if (el.dataset.copy) {
      copyText(el.dataset.copy, "CLI install command copied");
    }
  });

  document.getElementById("drawer-backdrop").addEventListener("click", closeDrawer);
  drawerEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.hasAttribute("data-close-drawer")) {
      closeDrawer();
    } else if (btn.dataset.drawerTab) {
      state.drawer.tab = btn.dataset.drawerTab;
      renderDrawer();
    } else if (btn.dataset.copy) {
      copyText(btn.dataset.copy);
    }
  });

  // Keyboard shortcuts: "/" focuses search, "Escape" closes detail drawer or mobile filter drawer
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.drawer.open) {
        closeDrawer();
      } else if (state.filtersOpen) {
        state.filtersOpen = false;
        updateFilterControls();
      }
    } else if (
      e.key === "/" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      document.activeElement?.tagName !== "INPUT" &&
      document.activeElement?.tagName !== "TEXTAREA" &&
      !document.activeElement?.isContentEditable
    ) {
      e.preventDefault();
      document.getElementById("search-input").focus();
    }
  });

  window.addEventListener("popstate", () => {
    const pluginParam = readUrlState();
    render();
    if (pluginParam) openDrawer(pluginParam, { pushHistory: false });
    else if (state.drawer.open) closeDrawer();
  });
}

async function boot() {
  bindEvents();
  clampCardPillRows(document.getElementById("plugin-grid"));
  document.fonts?.ready?.then(() => {
    clampCardPillRows(document.getElementById("plugin-grid"));
  });
  const initialPlugin = readUrlState();
  await loadVerifiedRegistry(state, {
    onReady: () => {
      populateCategories(state);
      renderStats(state);
      render();
    },
    onError: () => {
      renderStats(state);
      render();
    },
  });
  if (initialPlugin) {
    await openDrawer(initialPlugin, { pushHistory: false });
  }
}

boot();
