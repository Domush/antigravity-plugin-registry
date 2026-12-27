import { esc, formatDate } from "./render.js";

/**
 * Build user-facing status label, tooltip, and detail explanation for the
 * catalog Ed25519 signature verification card.
 */
export function buildSigSummary(state) {
  const keyShort = state.sigKeyId ? state.sigKeyId.slice(0, 8) : "";
  const signedDate = state.sigSignedAt ? formatDate(state.sigSignedAt) : "";
  if (state.sigState === "verified") {
    return {
      status: "Verified",
      label: keyShort ? `Tamper Check · ${keyShort}` : "Tamper Check",
      tooltip:
        `Verified in your browser: index-v2.json passed cryptographic Ed25519 signature verification` +
        `${keyShort ? ` (key ${keyShort})` : ""}${signedDate ? ` signed on ${signedDate}` : ""}. ` +
        `This proves the catalog metadata and security reports have not been altered since signing. Click for details.`,
      detailHtml:
        `<strong>Catalog signature verified.</strong> Your browser checked <code>index-v2.json</code> against ` +
        `<a href="./index-v2.json.sig" target="_blank" rel="noopener noreferrer">index-v2.json.sig</a> using a pinned Ed25519 public key` +
        `${state.sigKeyId ? ` (<code>${esc(state.sigKeyId)}</code>)` : ""}` +
        `${signedDate ? `, signed on <strong>${esc(signedDate)}</strong>` : ""}. ` +
        `This confirms catalog entries, commit SHAs, and security reports have not been modified in transit or tampered with since the registry pipeline signed them.`,
      alertClass: "alert-info",
    };
  }
  if (state.sigState === "invalid") {
    return {
      status: "Failed",
      label: "Signature Invalid",
      tooltip:
        "Signature check failed: catalog display is blocked because index-v2.json did not match its signed Ed25519 signature. Click for details.",
      detailHtml:
        `<strong>Catalog signature check failed.</strong> Catalog display is blocked because <code>index-v2.json</code> could not be verified against its detached Ed25519 signature.`,
      alertClass: "alert-danger",
    };
  }
  if (state.sigState === "unconfigured" || state.sigState === "unsupported") {
    return {
      status: state.sigStatus || "Unverified",
      label: "Tamper Check Off",
      tooltip:
        state.sigWarning ||
        "Browser could not run cryptographic Ed25519 verification for this catalog. Click for details.",
      detailHtml:
        `<strong>Catalog signature not verified.</strong> ${esc(state.sigWarning || "Ed25519 verification is unavailable in this environment.")}`,
      alertClass: "alert-warning",
    };
  }
  return {
    status: state.sigStatus || "Checking...",
    label: "Tamper Check",
    tooltip:
      "Cryptographic Ed25519 signature check on index-v2.json. Your browser verifies the catalog has not been tampered with since it was signed by the registry pipeline. Click for details.",
    detailHtml:
      `<strong>What is the catalog signature?</strong> Each time the registry updates, the pipeline signs <code>index-v2.json</code> with an Ed25519 key. Your browser verifies that signature locally to prove entries, commit SHAs, and audit results were not tampered with.`,
    alertClass: "alert-info",
  };
}

/**
 * Render top-of-page error, warning, and optional signature explanation alerts.
 */
export function renderAlertsHtml(state) {
  const parts = [];
  if (state.error) parts.push(`<div class="alert alert-danger">${esc(state.error)}</div>`);
  if (state.sigWarning) parts.push(`<div class="alert alert-warning">${esc(state.sigWarning)}</div>`);
  if (state.sigInfoOpen) {
    const info = buildSigSummary(state);
    parts.push(
      `<div class="alert ${info.alertClass} alert-dismissible"><span>${info.detailHtml}</span><button type="button" class="alert-close" data-close-sig-info aria-label="Dismiss signature explanation">&times;</button></div>`
    );
  }
  return parts.join("");
}

/**
 * Populate hero stat counters, dynamic signature status/tooltip, and registry timestamp.
 */
export function renderStats(state) {
  const plugins = state.index.plugins || [];
  document.getElementById("stat-total").textContent = String(plugins.length);
  document.getElementById("stat-low").textContent = String(
    plugins.filter((p) => p.security?.riskTier === "low").length
  );
  document.getElementById("stat-ui").textContent = String(
    plugins.filter((p) => p.surface?.hasSidebarUi).length
  );
  const sigInfo = buildSigSummary(state);
  const sigEl = document.getElementById("stat-sig");
  sigEl.textContent = sigInfo.status;
  sigEl.dataset.sigState = state.sigState;
  const sigLabelEl = document.getElementById("stat-sig-label");
  if (sigLabelEl) sigLabelEl.textContent = sigInfo.label;
  const sigBtn = document.getElementById("stat-btn-sig");
  if (sigBtn) sigBtn.title = sigInfo.tooltip;
  document.getElementById("registry-meta").textContent = state.index.generatedAt
    ? `Updated ${formatDate(state.index.generatedAt)} · Scanner v${state.index.scannerVersion || "1.0.0"}`
    : "Community Registry";
}

/**
 * Sync pressed/reset visual states on the hero stat buttons.
 */
export function syncStatCardStates(state, hasFilters) {
  document.getElementById("stat-btn-total")?.classList.toggle("is-reset-ready", hasFilters);
  document.getElementById("stat-btn-low")?.setAttribute("aria-pressed", String(state.risk === "low"));
  document.getElementById("stat-btn-ui")?.setAttribute("aria-pressed", String(state.surface === "sidebar_ui"));
  document.getElementById("stat-btn-sig")?.setAttribute("aria-pressed", String(Boolean(state.sigInfoOpen)));
}

/**
 * Bind click handlers for the interactive hero stat cards and alert dismissal.
 */
export function bindHeroStatEvents({ state, updateFilter, resetAll, render }) {
  document.getElementById("stat-btn-total")?.addEventListener("click", resetAll);
  document.getElementById("stat-btn-low")?.addEventListener("click", () =>
    updateFilter(() => {
      const next = state.risk === "low" ? "all" : "low";
      state.risk = next;
      document.getElementById("filter-risk").value = next;
      if (next === "low" && state.surface === "sidebar_ui") {
        state.surface = "all";
        document.getElementById("filter-surface").value = "all";
      }
    })
  );
  document.getElementById("stat-btn-ui")?.addEventListener("click", () =>
    updateFilter(() => {
      const next = state.surface === "sidebar_ui" ? "all" : "sidebar_ui";
      state.surface = next;
      document.getElementById("filter-surface").value = next;
      if (next === "sidebar_ui" && state.risk === "low") {
        state.risk = "all";
        document.getElementById("filter-risk").value = "all";
      }
    })
  );
  document.getElementById("stat-btn-sig")?.addEventListener("click", () => {
    state.sigInfoOpen = !state.sigInfoOpen;
    render();
  });
  document.getElementById("site-alerts")?.addEventListener("click", (e) => {
    if (e.target.closest("[data-close-sig-info]")) {
      state.sigInfoOpen = false;
      render();
    }
  });
}
