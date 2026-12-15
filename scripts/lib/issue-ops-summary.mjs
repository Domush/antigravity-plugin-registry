/**
 * Format the GitHub issue comment, label, and close state for issue-ops plugin submissions.
 */

const STEP_FAILURE_MESSAGES = [
  ["validate", "Generated output failed `validate-output.mjs` schema/parity checks."],
  ["sign", "Ed25519 registry signing (`sign-registry.mjs`) failed."],
  ["commit", "Failed to commit and push updated registry state to `registry-data`."],
  ["assemble", "Failed to assemble GitHub Pages bundle (`./pages-dist`)."],
  ["upload", "Failed to upload combined GitHub Pages artifact."],
];

function resolveEffectiveSummary({ summary, stepOutcomes = {}, jobStatus = "success" }) {
  const baseSummary =
    summary && typeof summary === "object"
      ? summary
      : { status: "error", reason: "Crawler exited without writing crawl-summary.json." };

  const stepFailures = [];
  for (const [key, message] of STEP_FAILURE_MESSAGES) {
    if (stepOutcomes[key] === "failure") {
      stepFailures.push(message);
    }
  }

  if (stepFailures.length > 0) {
    return {
      status: "error",
      reason: `${stepFailures.join(" ")} Inspect workflow run logs.`,
    };
  }

  if (jobStatus === "failure" || jobStatus === "cancelled") {
    const baseReason =
      baseSummary.status !== "indexed" && baseSummary.status !== "cached" && baseSummary.reason
        ? `${baseSummary.reason} (job status: \`${jobStatus}\`)`
        : `Workflow job ended with status \`${jobStatus}\` before publishing could complete.`;
    return {
      status: "error",
      reason: `${baseReason} Inspect workflow run logs.`,
    };
  }

  return baseSummary;
}

function formatSidebarUi(surface = {}) {
  if (!surface?.hasSidebarUi) return "No";
  const slots = Array.isArray(surface.uiSlots) ? surface.uiSlots.filter(Boolean) : [];
  if (slots.length > 0) return `Yes (${slots.join(", ")})`;
  const components = Array.isArray(surface.components) ? surface.components.filter(Boolean) : [];
  if (components.length > 0) return `Yes (${components.join(", ")})`;
  return "Yes";
}

function formatFindingsBlock(findings = []) {
  if (!Array.isArray(findings) || findings.length === 0) {
    return "_No static security or prompt-injection findings flagged._";
  }

  const rows = findings.slice(0, 15).map((f) => {
    const msg = String(f.message || "").replaceAll("|", "\\|").slice(0, 120);
    return `| **${f.severity}** | \`${f.id}\` | [\`${f.file}:${f.line}\`](${f.githubBlobUrl}) | ${msg} |`;
  });

  if (findings.length > 15) {
    rows.push(`\n_...and ${findings.length - 15} more finding(s) in the published detail JSON._`);
  }

  return ["| Severity | Rule | Location | Message |", "|---|---|---|---|", ...rows].join("\n");
}

/**
 * Build the issue comment markdown, label, and close reason from crawl-summary.json
 * and the optional per-plugin detail document.
 */
export function buildIssueOpsAuditResult({
  summary = null,
  detailDoc = null,
  targetRepo = "",
  publishedChange = false,
  stepOutcomes = {},
  jobStatus = "success",
  runUrl = "",
} = {}) {
  const effectiveSummary = resolveEffectiveSummary({ summary, stepOutcomes, jobStatus });

  if (
    (effectiveSummary.status === "indexed" || effectiveSummary.status === "cached") &&
    effectiveSummary.indexEntry
  ) {
    const e = effectiveSummary.indexEntry;
    const detail = detailDoc || effectiveSummary.detail || {};
    const release = detail.release || e.release || {};
    const repoUrl =
      typeof (detail.repoUrl || e.repoUrl) === "string" && (detail.repoUrl || e.repoUrl)
        ? detail.repoUrl || e.repoUrl
        : e.id
          ? `https://github.com/${e.id}`
          : "";
    const surface = detail.surface || e.surface || {};
    const findings = Array.isArray(effectiveSummary.findings)
      ? effectiveSummary.findings
      : Array.isArray(detail.securityReport?.findings)
        ? detail.securityReport.findings
        : [];
    const capabilities = e.security?.capabilities || detail.securityReport?.capabilities || [];
    const caps = capabilities.map((c) => `\`${c}\``).join(", ") || "None";
    const riskTier = e.security?.riskTier || detail.securityReport?.riskTier || "unverified";
    const heading =
      effectiveSummary.status === "cached"
        ? `### Already Up to Date: \`${e.id}\``
        : `### Indexed Successfully: \`${e.id}\``;

    const versionRef = release.ref ? `\`${e.version}\` (\`${release.ref}\`)` : `\`${e.version}\``;
    const pinnedCommit =
      release.sha && repoUrl
        ? `[\`${release.sha.slice(0, 12)}\`](${repoUrl}/commit/${release.sha})`
        : release.sha
          ? `\`${release.sha.slice(0, 12)}\``
          : "N/A";
    const treeSha = release.contentTreeSha256
      ? `\`${release.contentTreeSha256.slice(0, 16)}...\``
      : "N/A";

    const comment = [
      heading,
      "",
      `| Field | Value |`,
      `|---|---|`,
      `| **Display Name** | ${e.name} |`,
      `| **Version / Ref** | ${versionRef} |`,
      `| **Pinned Commit** | ${pinnedCommit} |`,
      `| **Tree SHA-256** | ${treeSha} |`,
      `| **Risk Tier** | **${riskTier}** |`,
      `| **Capabilities** | ${caps} |`,
      `| **Sidebar UI** | ${formatSidebarUi(surface)} |`,
      `| **Deploy Status** | ${publishedChange ? "Deploying to GitHub Pages now" : "No index changes required"} |`,
      "",
      "#### Audit Findings",
      formatFindingsBlock(findings),
    ].join("\n");

    return {
      comment,
      label: "indexed",
      stateReason: "completed",
    };
  }

  const lines = [
    `### Could Not Index \`${targetRepo}\``,
    "",
    `**Status:** \`${effectiveSummary.status}\``,
    `**Reason:** ${effectiveSummary.reason || "Unknown error"}`,
  ];
  if (runUrl) {
    lines.push("", `[View workflow run](${runUrl})`);
  }

  return {
    comment: lines.join("\n"),
    label: "rejected",
    stateReason: "not_planned",
  };
}
