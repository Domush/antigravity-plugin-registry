/**
 * Pure filter-state, URL synchronization, description truncation, and async sequence helpers
 * for the Antigravity Community Plugin Registry web portal.
 */

export const DESCRIPTION_TRUNCATE_LIMIT = 95;
export const PLUGIN_ID_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const VALID_SURFACES = new Set([
  "all",
  "sidebar_ui",
  "prompt_only",
  "mcp_stdio",
  "mcp_remote",
  "hooks",
]);
const VALID_RISKS = new Set(["all", "low", "elevated"]);
const VALID_SORTS = new Set(["default", "stars", "updated", "risk", "name"]);

function assertStateObject(state, fnName) {
  if (!state || typeof state !== "object") {
    throw new TypeError(`${fnName} requires a state object.`);
  }
}

/**
 * Validate an owner/repo plugin identifier without allowing dot-segments or path traversal.
 */
export function isValidPluginId(pluginId) {
  if (typeof pluginId !== "string" || !PLUGIN_ID_RE.test(pluginId)) return false;
  const [owner, repo] = pluginId.split("/");
  return owner !== "." && owner !== ".." && repo !== "." && repo !== "..";
}

/**
 * Build a relative per-plugin directory path (`plugins/<owner>/<repo>/`) for a valid plugin ID.
 * Returns "" for invalid or unsafe identifiers.
 */
export function buildPluginPath(pluginId) {
  if (!isValidPluginId(pluginId)) return "";
  const [owner, repo] = pluginId.split("/");
  return `plugins/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/`;
}

/**
 * Extract a validated `owner/repo` plugin ID from a pathname relative to basePathname.
 * Returns null if the pathname does not point to a per-plugin page.
 */
export function parsePluginPath(pathname = "", basePathname = "/") {
  if (typeof pathname !== "string") {
    throw new TypeError("parsePluginPath requires a string pathname.");
  }
  const normalizedBase =
    typeof basePathname === "string" && basePathname.startsWith("/")
      ? basePathname.endsWith("/")
        ? basePathname
        : `${basePathname}/`
      : "/";

  let rel = pathname;
  if (rel.startsWith(normalizedBase)) {
    rel = rel.slice(normalizedBase.length);
  } else if (rel.startsWith("/")) {
    rel = rel.slice(1);
  }

  const match = rel.match(/^plugins\/([^/?#]+)\/([^/?#]+)\/?$/);
  if (!match) return null;

  try {
    const owner = decodeURIComponent(match[1]);
    const repo = decodeURIComponent(match[2]);
    const id = `${owner}/${repo}`;
    return isValidPluginId(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * Count the number of active collapsible-drawer filters (category, surface, risk, noCreds).
 * Sort order is excluded so default/non-default sorting does not inflate the filter badge count.
 */
export function getActiveFilterCount(state) {
  assertStateObject(state, "getActiveFilterCount");
  let count = 0;
  if (state.cat && state.cat !== "all") count += 1;
  if (state.surface && state.surface !== "all") count += 1;
  if (state.risk && state.risk !== "all") count += 1;
  if (Boolean(state.noCreds)) count += 1;
  if (Boolean(state.npmOnly)) count += 1;
  return count;
}

/**
 * Return true when any search, filter, sort, or bookmark toggle differs from default state.
 */
export function hasActiveResettableFilters(state) {
  assertStateObject(state, "hasActiveResettableFilters");
  return (
    getActiveFilterCount(state) > 0 ||
    Boolean(typeof state.q === "string" && state.q.trim()) ||
    Boolean(typeof state.author === "string" && state.author.trim()) ||
    Boolean(state.sort && state.sort !== "default") ||
    Boolean(state.bookmarksOnly)
  );
}

/**
 * Format the toggle button label for the collapsible mobile filter drawer.
 */
export function formatFilterToggleLabel(activeCount) {
  if (!Number.isInteger(activeCount) || activeCount < 0) {
    throw new TypeError("formatFilterToggleLabel requires a non-negative integer activeCount.");
  }
  return activeCount > 0 ? `Filters (${activeCount})` : "Filters";
}

/**
 * Determine whether a plugin card description exceeds the compact preview threshold.
 */
export function shouldTruncateDescription(summaryText) {
  if (typeof summaryText !== "string") return false;
  return summaryText.trim().length > DESCRIPTION_TRUNCATE_LIMIT;
}

/**
 * Parse URL query parameters into validated filter state.
 */
export function parseFilterParams(search = "") {
  if (typeof search !== "string") {
    throw new TypeError("parseFilterParams requires a string query.");
  }
  const params = new URLSearchParams(search);
  const rawSurface = params.get("surface") || "all";
  const rawRisk = params.get("risk") || "all";
  const rawSort = params.get("sort") || "default";

  return {
    q: params.get("q") || "",
    author: params.get("author") || "",
    cat: params.get("cat") || "all",
    surface: VALID_SURFACES.has(rawSurface) ? rawSurface : "all",
    risk: VALID_RISKS.has(rawRisk) ? rawRisk : "all",
    sort: VALID_SORTS.has(rawSort) ? rawSort : "default",
    noCreds: params.get("nocreds") === "1",
    npmOnly: params.get("npm") === "1",
    bookmarksOnly: params.get("saved") === "1",
  };
}

/**
 * Build URLSearchParams representing the current non-default filter state.
 */
export function buildFilterSearchParams(state) {
  assertStateObject(state, "buildFilterSearchParams");
  const params = new URLSearchParams();
  if (typeof state.q === "string" && state.q.trim()) params.set("q", state.q.trim());
  if (typeof state.author === "string" && state.author.trim()) params.set("author", state.author.trim());
  if (state.cat && state.cat !== "all") params.set("cat", state.cat);
  if (state.surface && state.surface !== "all") params.set("surface", state.surface);
  if (state.risk && state.risk !== "all") params.set("risk", state.risk);
  if (state.sort && state.sort !== "default") params.set("sort", state.sort);
  if (state.noCreds) params.set("nocreds", "1");
  if (state.npmOnly) params.set("npm", "1");
  if (state.bookmarksOnly) params.set("saved", "1");
  return params;
}

/**
 * Create a monotonic sequence guard for async drawer fetches to discard stale responses.
 */
export function createSequenceGuard() {
  let currentSeq = 0;
  let hasActiveToken = false;
  return {
    next() {
      currentSeq += 1;
      hasActiveToken = true;
      return currentSeq;
    },
    isCurrent(seq) {
      return hasActiveToken && Number.isInteger(seq) && seq > 0 && seq === currentSeq;
    },
    invalidate() {
      currentSeq += 1;
      hasActiveToken = false;
      return currentSeq;
    },
  };
}
