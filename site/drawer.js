import { capLabel, capTooltip, riskTooltip } from "./capabilities.js";
import { buildPluginPath, isValidPluginId } from "./filters.js";
import { renderMarkdown } from "./markdown.js";
import {
  esc,
  formatDate,
  renderPluginIcon,
  safeHttpUrl,
} from "./render.js";

// ---------------------------------------------------------------------------
// Slide-Over Plugin Detail, Security Audit & README Drawer Rendering
// ---------------------------------------------------------------------------
export function getReleaseInfo(plugin, detail = null) {
  const rel =
    (detail?.release && typeof detail.release === "object" ? detail.release : null) ||
    (plugin?.release && typeof plugin.release === "object" ? plugin.release : {});
  return {
    sha: typeof rel.sha === "string" ? rel.sha.trim() : "",
    ref: typeof rel.ref === "string" ? rel.ref.trim() : "",
    contentTreeSha256: typeof rel.contentTreeSha256 === "string" ? rel.contentTreeSha256.trim() : "",
    tarballUrl: typeof rel.tarballUrl === "string" ? rel.tarballUrl : "",
    archiveBytes: Number.isFinite(rel.archiveBytes) ? rel.archiveBytes : 0,
  };
}

export function resolveRepoHref(plugin, detail = null) {
  const raw =
    detail?.repoUrl ??
    plugin?.repoUrl ??
    (isValidPluginId(plugin?.id) ? `https://github.com/${plugin.id}` : "");
  return safeHttpUrl(raw);
}

export function renderInstallTab(p, detail, { cliCmd, clientPluginRepo, caps }) {
  const envVars = detail?.credentials?.envVars || [];
  const oauth = detail?.credentials?.oauthProviders || [];
  const slashCmds = detail?.collisions?.slashCommands || [];
  const mcpNames = detail?.collisions?.mcpServerNames || [];

  const release = getReleaseInfo(p, detail);
  const repoHref = resolveRepoHref(p, detail);
  const minAppVersion = detail?.minAppVersion ?? detail?.manifest?.minAppVersion ?? p?.minAppVersion;
  const npmInfo = detail?.npm || p?.npm || null;
  const clientHref = safeHttpUrl(clientPluginRepo);
  const commitHref =
    repoHref && release.sha
      ? safeHttpUrl(`${repoHref.replace(/\/+$/, "")}/commit/${encodeURIComponent(release.sha)}`)
      : "";
  const tarballHref = safeHttpUrl(release.tarballUrl);

  return `
    <section class="panel">
      <h3>Install via Antigravity CLI</h3>
      ${
        cliCmd
          ? `<div class="cmd-row">
              <code>${esc(cliCmd)}</code>
              <button type="button" class="btn btn-secondary" data-copy="${esc(cliCmd)}" title="Copy CLI install command">Copy</button>
            </div>`
          : `<p class="muted" style="margin:0;font-size:12px">CLI install command unavailable for this entry.</p>`
      }
      <p class="muted" style="margin:0;font-size:12px">
        Want 1-click GUI installs with automatic <code>contentTreeSha256</code> verification, permission diffs, and update alerts?
        ${
          clientHref
            ? `Install the <a href="${esc(clientHref)}" target="_blank" rel="noopener noreferrer">Community Marketplace sidebar plugin</a>.`
            : "Install the Community Marketplace sidebar plugin."
        }
      </p>
    </section>

    <section class="panel">
      <h3>Verified Release Provenance</h3>
      <ul class="kv-list">
        <li><strong>Pinned Commit:</strong> ${
          commitHref
            ? `<a href="${esc(commitHref)}" target="_blank" rel="noopener noreferrer"><code>${esc(release.sha)}</code></a>`
            : `<code>${esc(release.sha || "unavailable")}</code>`
        }${release.ref ? ` (${esc(release.ref)})` : ""}</li>
        <li><strong>Tree SHA-256:</strong> <code>${esc(release.contentTreeSha256 || "unavailable")}</code></li>
        <li><strong>Pinned Archive:</strong> ${
          tarballHref
            ? `<a href="${esc(tarballHref)}" target="_blank" rel="noopener noreferrer">Download audited tarball</a> (${Math.round(release.archiveBytes / 1024)} KB)`
            : `<span class="muted">Archive download unavailable</span>`
        }</li>
        ${minAppVersion ? `<li><strong>Minimum Antigravity App:</strong> v${esc(minAppVersion)}</li>` : ""}
        ${npmInfo?.pkg ? `<li><strong>npm Package:</strong> <code>${esc(npmInfo.pkg)}</code> (${esc(npmInfo.weeklyDownloads ?? 0)} weekly downloads)</li>` : ""}
      </ul>
    </section>

    <section class="panel">
      <h3>Capabilities &amp; Components</h3>
      <div class="pill-row">
        ${caps.map((c) => `<span class="badge" title="${esc(capTooltip(c))}">${esc(capLabel(c))}</span>`).join("")}
      </div>
      ${slashCmds.length ? `<div style="font-size:12px"><strong>Slash Commands:</strong> ${slashCmds.map((c) => `<code>${esc(c)}</code>`).join(", ")}</div>` : ""}
      ${mcpNames.length ? `<div style="font-size:12px"><strong>MCP Servers:</strong> ${mcpNames.map((n) => `<code>${esc(n)}</code>`).join(", ")}</div>` : ""}
    </section>

    ${
      envVars.length > 0 || oauth.length > 0
        ? `
      <section class="panel">
        <h3>Required Credentials</h3>
        <ul class="kv-list">
          ${envVars.map((e) => `<li><code>${esc(e.name)}</code> (${e.required ? "required" : "optional"}) &mdash; ${esc(e.description)}</li>`).join("")}
          ${oauth.map((o) => `<li>OAuth Provider: <strong>${esc(o)}</strong></li>`).join("")}
        </ul>
      </section>
    `
        : ""
    }
  `;
}

export function renderAuditTab(detail, findings) {
  const history = detail?.history || [];
  return `
    <section class="panel">
      <h3>Static Security Findings (${findings.length})</h3>
      ${
        findings.length === 0
          ? `<p class="muted" style="margin:0">No code, manifest, or prompt-injection warnings flagged at this commit.</p>`
          : findings
              .map((f) => {
                const badgeClass =
                  f.severity === "critical" || f.severity === "high"
                    ? "risk-high"
                    : f.severity === "medium"
                      ? "risk-elevated"
                      : "risk-low";
                const blobHref = safeHttpUrl(f?.githubBlobUrl);
                const inspectAction = blobHref
                  ? `<a
                      class="btn btn-secondary"
                      style="padding:4px 8px;font-size:12px"
                      href="${esc(blobHref)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open ${esc(f?.file || "source")} at line ${esc(f?.line ?? "")} on GitHub"
                    >
                      Inspect Line &nearr;
                    </a>`
                  : `<button
                      type="button"
                      class="btn btn-secondary"
                      style="padding:4px 8px;font-size:12px"
                      disabled
                      title="GitHub source URL unavailable for this finding"
                    >
                      Inspect Line &nearr;
                    </button>`;
                return `
                <div class="finding">
                  <div class="finding-head">
                    <span>
                      <span class="badge ${badgeClass}">${esc(f.severity)}</span>
                      <strong>${esc(f.id)}</strong> <span class="muted">(${esc(f.layer)})</span>
                    </span>
                    ${inspectAction}
                  </div>
                  <div style="font-size:13px">${esc(f.message)}</div>
                  <div class="muted" style="font-size:12px">${esc(f.file)}:${esc(f.line)}</div>
                  ${f.snippet ? `<pre class="code-block">${esc(f.snippet)}</pre>` : ""}
                </div>
              `;
              })
              .join("")
      }
    </section>

    ${
      history.length > 0
        ? `
      <section class="panel">
        <h3>Scanned Version History</h3>
        <ul class="kv-list">
          ${history
            .map((h) => {
              const histSha = String(h?.sha || "").slice(0, 10) || "unknown";
              const histTier = h?.riskTier || "unverified";
              return `
            <li>
              <strong>v${esc(h?.version || "0.0.0")}</strong> (<code>${esc(histSha)}</code>) &middot;
              <span class="badge risk-${esc(histTier)}">${esc(histTier)}</span> &middot;
              <span class="muted">${esc((h?.capabilities || []).join(", "))}</span>
            </li>
          `;
            })
            .join("")}
        </ul>
      </section>
    `
        : ""
    }
  `;
}

export function renderReadmeTab(p, detail) {
  const release = getReleaseInfo(p, detail);
  const mdOpts = {
    linkMode: "anchor",
    repoUrl: resolveRepoHref(p, detail),
    sha: release.sha,
  };
  const releaseNotesHtml = detail?.latestReleaseNotes
    ? renderMarkdown(detail.latestReleaseNotes, mdOpts)
    : "";
  const readmeHtml = detail?.readmeMarkdown
    ? renderMarkdown(detail.readmeMarkdown, mdOpts)
    : "";

  const notesTitle = release.ref ? `Release Notes (${esc(release.ref)})` : "Release Notes";
  return `
    ${
      releaseNotesHtml
        ? `<section class="panel"><h3>${notesTitle}</h3>${releaseNotesHtml}</section>`
        : ""
    }
    <section class="panel">
      <h3>README</h3>
      ${readmeHtml || `<p class="muted" style="margin:0">No README available.</p>`}
    </section>
  `;
}

/**
 * Compute the canonical share URL for a plugin using clean per-plugin paths.
 */
export function buildPluginShareUrl(pluginId, { siteBaseUrl = "" } = {}) {
  const relPath = buildPluginPath(pluginId);
  if (siteBaseUrl) {
    const normalizedBase = siteBaseUrl.endsWith("/") ? siteBaseUrl : `${siteBaseUrl}/`;
    return relPath ? `${normalizedBase}${relPath}` : normalizedBase;
  }
  const origin = globalThis.window?.location?.origin || "";
  const pathname = globalThis.window?.location?.pathname || "/";
  if (!relPath) return `${origin}${pathname}`;
  const cleanPath = pathname.replace(/plugins\/[^/]+\/[^/]+\/?$/, "");
  const basePath = cleanPath.endsWith("/") ? cleanPath : `${cleanPath}/`;
  return `${origin}${basePath}${relPath}`;
}

/**
 * Render the slide-over plugin detail drawer content for the currently selected plugin.
 */
export function renderDrawerContent(state, { registryGithubRepo, clientPluginRepo, siteBaseUrl = "" }) {
  if (!state.drawer.open) return;
  const container = document.getElementById("drawer-inner");
  const p = (state.index.plugins || []).find((x) => x.id === state.drawer.pluginId);
  if (!p) {
    container.innerHTML = `
      <div class="drawer-head">
        <button type="button" class="btn btn-secondary drawer-back" data-close-drawer title="Back to plugin list (Esc)">&larr; Back</button>
        <div class="drawer-identity">
          <div class="drawer-title-meta">
            <h2 class="drawer-title">Plugin Not Found</h2>
          </div>
        </div>
      </div>
      <div class="drawer-body">
        <p class="muted" style="margin:0">The requested plugin could not be found in the loaded catalog.</p>
      </div>
    `;
    return;
  }

  const detail = state.drawer.detail;
  const release = getReleaseInfo(p, detail);
  const repoHref = resolveRepoHref(p, detail);
  const registryHref = safeHttpUrl(registryGithubRepo);
  const findings = detail?.securityReport?.findings || [];
  const caps = detail?.securityReport?.capabilities || p.security?.capabilities || [];
  const license = detail?.license || p?.license || "Unknown";
  const cliCmd = repoHref ? `agy plugin install ${repoHref}` : "";
  const shareUrl = buildPluginShareUrl(p.id, { siteBaseUrl });
  const reportHref = registryHref
    ? safeHttpUrl(
        `${registryHref.replace(/\/+$/, "")}/issues/new?title=${encodeURIComponent(`Report plugin: ${p.id}`)}` +
          `&body=${encodeURIComponent(`Plugin: ${p.id}\nPinned SHA: ${release.sha}\nReason:\n`)}`
      )
    : "";

  let bodyHtml = "";
  if (state.drawer.loading) {
    bodyHtml = `<p class="muted">Loading security audit report and README...</p>`;
  } else if (state.drawer.error) {
    bodyHtml = `<div class="alert alert-danger">${esc(state.drawer.error)}</div>`;
  } else if (state.drawer.tab === "install") {
    bodyHtml = renderInstallTab(p, detail, { cliCmd, clientPluginRepo, caps });
  } else if (state.drawer.tab === "audit") {
    bodyHtml = renderAuditTab(detail, findings);
  } else {
    bodyHtml = renderReadmeTab(p, detail);
  }

  const risk = p.security?.riskTier || "unverified";
  const githubBtnHtml = repoHref
    ? `<a class="btn btn-secondary" href="${esc(repoHref)}" target="_blank" rel="noopener noreferrer" title="Open repository on GitHub">GitHub &nearr;</a>`
    : `<button type="button" class="btn btn-secondary" disabled title="Repository URL unavailable">GitHub &nearr;</button>`;
  const reportBtnHtml = reportHref
    ? `<a class="btn btn-danger" href="${esc(reportHref)}" target="_blank" rel="noopener noreferrer" title="Report security or policy issue on GitHub">Report</a>`
    : `<button type="button" class="btn btn-danger" disabled title="Report URL unavailable">Report</button>`;

  container.innerHTML = `
    <div class="drawer-head">
      <button type="button" class="btn btn-secondary drawer-back" data-close-drawer title="Back to plugin list (Esc)">&larr; Back</button>
      <div class="drawer-identity">
        ${renderPluginIcon(p, { size: 40 })}
        <div class="drawer-title-meta">
          <h2 class="drawer-title">${esc(p.name)}</h2>
          <div class="muted drawer-subtitle">
            ${esc(p.id)} &middot; v${esc(p.version)} &middot; ${esc(license)} &middot; Updated ${esc(formatDate(p.stats?.pushedAt))}
          </div>
        </div>
      </div>
    </div>

    <div class="drawer-tabs">
      <button type="button" class="drawer-tab ${state.drawer.tab !== "install" && state.drawer.tab !== "audit" ? "is-active" : ""}" data-drawer-tab="readme" title="Read the plugin README and release notes">
        README &amp; Notes
      </button>
      <button type="button" class="drawer-tab ${state.drawer.tab === "install" ? "is-active" : ""}" data-drawer-tab="install" title="View CLI install command, verified commit provenance, and capabilities">
        Install &amp; Overview
      </button>
      <button type="button" class="drawer-tab ${state.drawer.tab === "audit" ? "is-active" : ""}" data-drawer-tab="audit" title="Inspect static security scan findings and version audit history">
        Security Audit (${findings.length})
      </button>
    </div>

    <div class="drawer-body">${bodyHtml}</div>

    <div class="drawer-foot">
      <button
        type="button"
        class="badge risk-${esc(risk)}"
        data-drawer-tab="audit"
        title="${esc(riskTooltip(risk))}"
      >
        Risk: ${esc(risk)}
      </button>
      <div class="card-actions">
        <button type="button" class="btn btn-secondary" data-copy="${esc(shareUrl)}" title="Copy direct link to this plugin">Copy Link</button>
        ${githubBtnHtml}
        ${reportBtnHtml}
      </div>
    </div>
  `;
}
