import { capLabel, capTooltip, riskTooltip } from "./capabilities.js";
import { buildPluginPath, isValidPluginId } from "./filters.js";
import { isEverythingAntigravityPlugin, isOfficialPlugin } from "./ranking.js";

// ---------------------------------------------------------------------------
// Formatting, Icon, Stat & Card DOM Rendering Helpers
// ---------------------------------------------------------------------------
export function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Validate a URL string and allow only http: or https: schemes; return "" otherwise.
 */
export function safeHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
  } catch {
    return "";
  }
}

export function starIconSvg(isSaved) {
  if (isSaved) {
    return `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
}

function safeHttpsImageUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("https://")) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}

function computeInitials(name) {
  const words = String(name || "")
    .trim()
    .split(/[\s/_.-]+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const single = words[0] || "AG";
  return single.slice(0, 2).toUpperCase();
}

export function renderPluginIcon(p, { size = 34 } = {}) {
  const iconUrl = safeHttpsImageUrl(p?.iconUrl);
  const hasExplicitAvatar = Boolean(p?.author && "avatarUrl" in p.author);
  const explicitAvatar = safeHttpsImageUrl(p?.author?.avatarUrl);
  const login = typeof p?.author?.login === "string" ? p.author.login.trim() : "";
  const derivedAvatar =
    !hasExplicitAvatar && login && /^[A-Za-z0-9-]+$/.test(login)
      ? safeHttpsImageUrl(`https://github.com/${encodeURIComponent(login)}.png?size=64`)
      : "";
  const avatarUrl = explicitAvatar || derivedAvatar;
  const primaryUrl = iconUrl || avatarUrl;
  const initials = computeInitials(p?.name || p?.pluginName || p?.id);
  const sizeClass = size >= 38 ? "avatar avatar-lg" : "avatar";

  if (!primaryUrl) {
    return `<span class="${sizeClass} avatar-monogram" aria-hidden="true">${esc(initials)}</span>`;
  }

  const fallbackAttr =
    iconUrl && avatarUrl && avatarUrl !== iconUrl
      ? ` data-fallback-src="${esc(avatarUrl)}"`
      : "";
  const altText = iconUrl ? `${p?.name || "Plugin"} icon` : `${p?.author?.login || "Author"}`;

  return `<img class="${sizeClass}" src="${esc(primaryUrl)}" alt="${esc(altText)}" loading="lazy" width="${esc(size)}" height="${esc(size)}" data-initials="${esc(initials)}"${fallbackAttr} />`;
}

export function swapBrokenIcon(event) {
  const img = event?.target;
  if (!img || img.tagName !== "IMG" || !img.classList?.contains("avatar")) return;
  const fallbackSrc = img.dataset?.fallbackSrc;
  if (fallbackSrc && img.dataset?.fallbackTried !== "1") {
    img.dataset.fallbackTried = "1";
    img.src = fallbackSrc;
    return;
  }
  const mono = document.createElement("span");
  mono.className = img.classList.contains("avatar-lg")
    ? "avatar avatar-monogram avatar-lg"
    : "avatar avatar-monogram";
  mono.setAttribute("aria-hidden", "true");
  mono.textContent = img.dataset?.initials || "AG";
  img.replaceWith(mono);
}

export function formatDate(iso) {
  if (!iso) return "unknown";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "unknown"
    : d.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
}

export function populateCategories(state) {
  const select = document.getElementById("filter-category");
  const cats = new Set();
  for (const p of state.index.plugins || []) {
    for (const c of p.categories || []) cats.add(c);
  }
  select.innerHTML =
    `<option value="all">All Categories</option>` +
    [...cats]
      .sort()
      .map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)
      .join("");
  select.value = cats.has(state.cat) ? state.cat : "all";
  state.cat = select.value;
}

/**
 * Build a safe relative or base-prefixed href (`./plugins/<owner>/<repo>/`) for a plugin ID.
 * Returns "" when the identifier is invalid or unsafe.
 */
export function buildPluginHref(pluginId, basePrefix = "./") {
  const rel = buildPluginPath(pluginId);
  if (!rel) return "";
  const cleanBase = typeof basePrefix === "string" && basePrefix ? basePrefix : "./";
  const normalized = cleanBase.endsWith("/") ? cleanBase : `${cleanBase}/`;
  return `${normalized}${rel}`;
}

const MAX_CARD_PILLS = 6;

export const CRITICAL_CARD_CAPABILITIES = new Set([
  "credential_access",
  "prompt_injection_suspect",
  "runs_shell_hooks",
  "unpinned_remote_runtime",
  "telemetry_tracking",
  "dynamic_code_exec",
]);

function toNonNegInt(val) {
  return Number.isInteger(val) && val > 0 ? val : 0;
}

/**
 * Filter and deduplicate capabilities to critically high-risk threat pills for card display.
 */
export function selectCriticalCardCapabilities(capabilities = [], maxCount = MAX_CARD_PILLS) {
  if (!Array.isArray(capabilities) || maxCount <= 0) return [];
  const unique = [];
  for (const c of capabilities) {
    if (CRITICAL_CARD_CAPABILITIES.has(c) && !unique.includes(c)) {
      unique.push(c);
      if (unique.length >= maxCount) break;
    }
  }
  return unique;
}

function renderAuditBadge({ pluginId, pluginHref, hashOnly = false, cssClass, title, text }) {
  if (hashOnly || pluginHref) {
    const href = hashOnly ? "#audit" : `${pluginHref}#audit`;
    const openAttrs = !hashOnly && pluginId ? ` data-open-plugin="${esc(pluginId)}" data-open-tab="audit"` : "";
    return `<a class="${esc(cssClass)}" href="${esc(href)}"${openAttrs} title="${esc(title)}">${esc(text)}</a>`;
  }
  return `<button type="button" class="${esc(cssClass)}" data-open-plugin="${esc(pluginId)}" data-open-tab="audit" title="${esc(title)}">${esc(text)}</button>`;
}

/**
 * Render non-zero High (critical + high) and Medium security flag count badges.
 */
export function renderFlagCountBadges(findingCounts, { pluginId = "", pluginHref = "", hashOnly = false } = {}) {
  const critCount = toNonNegInt(findingCounts?.critical);
  const highOnlyCount = toNonNegInt(findingCounts?.high);
  const highTotal = critCount + highOnlyCount;
  const medCount = toNonNegInt(findingCounts?.medium);
  const badges = [];

  if (highTotal > 0) {
    const highTitle =
      critCount > 0 && highOnlyCount > 0
        ? `${critCount} critical and ${highOnlyCount} high-severity security flags. Click to inspect audit.`
        : critCount > 0
          ? `${critCount} critical-severity security ${critCount === 1 ? "flag" : "flags"}. Click to inspect audit.`
          : `${highOnlyCount} high-severity security ${highOnlyCount === 1 ? "flag" : "flags"}. Click to inspect audit.`;
    badges.push(
      renderAuditBadge({
        pluginId,
        pluginHref,
        hashOnly,
        cssClass: "badge risk-high badge-flag-count",
        title: highTitle,
        text: `${highTotal} High`,
      })
    );
  }

  if (medCount > 0) {
    badges.push(
      renderAuditBadge({
        pluginId,
        pluginHref,
        hashOnly,
        cssClass: "badge risk-elevated badge-flag-count",
        title: `${medCount} medium-severity security ${medCount === 1 ? "flag" : "flags"}. Click to inspect audit.`,
        text: `${medCount} Med`,
      })
    );
  }

  return badges;
}

/**
 * Render verified npm package and API key/OAuth credential badges when applicable.
 */
export function renderPackageAndCredBadges(p) {
  const badges = [];
  const npmPkg = typeof p?.npm?.pkg === "string" ? p.npm.pkg.trim() : "";
  if (npmPkg) {
    const downloads = Number.isFinite(p?.npm?.weeklyDownloads) ? p.npm.weeklyDownloads : 0;
    badges.push(
      `<span class="badge badge-npm" title="${esc(`Published on npm: ${npmPkg} (${downloads} weekly downloads)`)}">npm</span>`
    );
  }
  if (p?.requiresCredentials) {
    badges.push(
      `<span class="badge risk-elevated" title="Requires API keys or OAuth credentials">API Key / OAuth</span>`
    );
  }
  return badges;
}

/**
 * Clamp each card's `.pill-row` to at most 2 wrapped rows so extra pills never
 * spill onto a 3rd row or get half-clipped.
 */
export function clampCardPillRows(rootEl) {
  if (!rootEl?.querySelectorAll) return;
  for (const row of rootEl.querySelectorAll(".card .pill-row")) {
    const items = [...row.children];
    for (const item of items) {
      if (item.dataset?.rowClamped === "1") {
        item.hidden = false;
        delete item.dataset.rowClamped;
      }
    }
    const rowTops = [];
    for (const item of items) {
      if (item.hidden) continue;
      const top = item.offsetTop;
      if (rowTops.length === 0 || top > rowTops[rowTops.length - 1] + 2) {
        rowTops.push(top);
      }
      if (rowTops.length > 2) {
        item.hidden = true;
        item.dataset.rowClamped = "1";
      }
    }
  }
}

export function renderCard(p, state, { basePrefix = "./" } = {}) {
  const official = isOfficialPlugin(p);
  const isOfficialAuthor = isEverythingAntigravityPlugin(p);
  const risk = p.security?.riskTier || "unverified";
  const isSaved = Boolean(state.bookmarks?.has?.(p.id));
  const rawRepo = p?.repoUrl ?? (isValidPluginId(p?.id) ? `https://github.com/${p.id}` : "");
  const repoHref = safeHttpUrl(rawRepo);
  const cliCmd = repoHref ? `agy plugin install ${repoHref}` : "";
  const pluginHref = buildPluginHref(p?.id, basePrefix);
  const flagBadges = renderFlagCountBadges(p.security?.findingCounts, {
    pluginId: p.id,
    pluginHref,
  });
  const criticalCapBadges = selectCriticalCardCapabilities(
    p.security?.capabilities,
    Math.max(0, MAX_CARD_PILLS - 1 - flagBadges.length)
  ).map((c) => `<span class="badge risk-high" title="${esc(capTooltip(c))}">${esc(capLabel(c))}</span>`);
  const extraMetaBadges = renderPackageAndCredBadges(p);
  const summaryText = p.summary || "No description provided.";
  const authorLogin = typeof p?.author?.login === "string" ? p.author.login.trim() : "";
  const activeAuthor = typeof state.author === "string" ? state.author.trim().toLowerCase() : "";
  const isAuthorFiltered = Boolean(activeAuthor && authorLogin && activeAuthor === authorLogin.toLowerCase());
  const authorEl = authorLogin
    ? `<button type="button" class="author-filter-btn${isAuthorFiltered ? " is-active" : ""}" data-filter-author="${esc(authorLogin)}" aria-pressed="${isAuthorFiltered}" title="${esc(isAuthorFiltered ? `Clear author filter (${authorLogin})` : `Show all plugins by ${authorLogin}`)}">${esc(authorLogin)}</button>`
    : "unknown";

  const officialBadgeEl = isOfficialAuthor
    ? `<div class="card-official-bar"><span class="badge badge-official" title="Official plugin maintained by @EverythingAntigravity">Official @EverythingAntigravity plugin</span></div>`
    : "";
  const titleEl = pluginHref
    ? `<a
            class="card-title-link"
            href="${esc(pluginHref)}"
            data-open-plugin="${esc(p.id)}"
            data-open-tab="readme"
            title="${esc(`Open ${p.name} details and README`)}"
          >
            <span class="card-name">${esc(p.name)}</span>
          </a>`
    : `<button
            type="button"
            class="card-title-btn"
            data-open-plugin="${esc(p.id)}"
            data-open-tab="readme"
            title="${esc(`Open ${p.name} details and README`)}"
          >
            <span class="card-name">${esc(p.name)}</span>
          </button>`;

  const riskBadgeEl = renderAuditBadge({
    pluginId: p.id,
    pluginHref,
    cssClass: `badge risk-${risk}`,
    title: riskTooltip(risk),
    text: `Risk: ${risk}`,
  });
  const cardPills = [riskBadgeEl, ...flagBadges, ...criticalCapBadges, ...extraMetaBadges].slice(
    0,
    MAX_CARD_PILLS
  );

  const detailsActionEl = pluginHref
    ? `<a
            class="btn btn-details"
            href="${esc(pluginHref)}"
            data-open-plugin="${esc(p.id)}"
            data-open-tab="readme"
            title="View README, install instructions, and security audit"
          >
            Details
          </a>`
    : `<button
            type="button"
            class="btn btn-details"
            data-open-plugin="${esc(p.id)}"
            data-open-tab="readme"
            title="View README, install instructions, and security audit"
          >
            Details
          </button>`;

  const cardClasses = ["card"];
  if (official) cardClasses.push("card-official");
  else if (isOfficialAuthor) cardClasses.push("card-official-author");

  return `
    <article class="${cardClasses.join(" ")}">
      ${officialBadgeEl}
      <div class="card-head">
        <div class="card-identity">
          ${renderPluginIcon(p)}
          <div class="card-title-group">
            ${titleEl}
            <div class="card-sub">
              ${authorEl} &middot; v${esc(p.version)} &middot; &#9733; ${esc(p.stats?.stars ?? 0)}
            </div>
          </div>
        </div>
        <button
          type="button"
          class="star-btn ${isSaved ? "is-saved" : ""}"
          data-bookmark="${esc(p.id)}"
          aria-pressed="${isSaved}"
          title="${isSaved ? "Remove from saved plugins" : "Save plugin locally"}"
          aria-label="${isSaved ? "Remove from saved plugins" : "Save plugin locally"}"
        >
          ${starIconSvg(isSaved)}
        </button>
      </div>

      <p class="card-summary">${esc(summaryText)}</p>

      <div class="pill-row">
        ${cardPills.join("")}
      </div>

      <div class="card-foot">
        <div class="card-actions">
          ${detailsActionEl}
          <button
            type="button"
            class="btn btn-secondary"
            ${cliCmd ? `data-copy="${esc(cliCmd)}" title="${esc(`Copy CLI install command: ${cliCmd}`)}"` : `disabled title="CLI install command unavailable"`}
          >
            Copy CLI
          </button>
        </div>
        ${
          repoHref
            ? `<a
          class="muted card-github-link"
          href="${esc(repoHref)}"
          target="_blank"
          rel="noopener noreferrer"
          title="Open repository on GitHub"
        >
          GitHub &nearr;
        </a>`
            : `<span class="muted card-github-link">GitHub unavailable</span>`
        }
      </div>
    </article>
  `;
}
