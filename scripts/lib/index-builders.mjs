import { computeDefaultScore } from "../../site/ranking.js";
import fs from "node:fs/promises";
import path from "node:path";

const INDEX_SUMMARY_MAX_LEN = 120;
const INDEX_MAX_TAGS = 5;
const INDEX_MAX_CAPS = 6;
const BOILERPLATE_INDEX_TAGS = new Set([
  "agy",
  "agy-plugin",
  "agy-plugins",
  "antigravity",
  "antigravity-plugin",
  "antigravity-plugins",
  "google-antigravity",
  "antigravity-ai",
  "antigravity-ide",
  "antigravity-app",
]);
const PRIORITY_INDEX_CAPS = [
  "prompt_injection_suspect",
  "telemetry_tracking",
  "unpinned_remote_runtime",
  "contains_minified",
  "credential_access",
  "dynamic_code_exec",
  "runs_shell_hooks",
  "runs_local_hooks",
];
const LEGACY_UPDATE_TITLE = "Antigravity Community Marketplace (Update Required)";
const LEGACY_UPDATE_SUMMARY =
  "Your marketplace plugin version is outdated for the v2 registry. Update to the latest release to browse all community plugins.";

/**
 * Select up to 6 capabilities for compact index entries, prioritizing critical
 * threat capabilities while preserving `prompt_rules_only` for surface filtering.
 */
export function selectIndexCapabilities(capabilities = [], limit = INDEX_MAX_CAPS) {
  const list = Array.isArray(capabilities)
    ? [...new Set(capabilities.filter((c) => typeof c === "string" && c.trim().length > 0))]
    : [];
  const prioritized = [
    ...PRIORITY_INDEX_CAPS.filter((c) => list.includes(c)),
    ...list.filter((c) => !PRIORITY_INDEX_CAPS.includes(c)),
  ];
  if (prioritized.length <= limit) return prioritized;

  const head = prioritized.slice(0, limit);
  if (prioritized.includes("prompt_rules_only") && !head.includes("prompt_rules_only")) {
    return [...head.slice(0, limit - 1), "prompt_rules_only"];
  }
  return head;
}

/**
 * Select up to 5 meaningful tags for compact index entries by removing
 * generic discovery/topic noise tags that appear on nearly every plugin.
 */
export function selectIndexTags(tags = [], limit = INDEX_MAX_TAGS) {
  if (!Array.isArray(tags) || limit <= 0) return [];
  const seen = new Set();
  const out = [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const tag = raw.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (BOILERPLATE_INDEX_TAGS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= limit) break;
  }
  return out;
}

function buildCompactAuthor(author = {}) {
  const login = typeof author.login === "string" && author.login.trim() ? author.login.trim() : "unknown";
  return { login };
}

/**
 * Build an enriched v2 per-plugin detail document containing full provenance,
 * metadata, stats, npm status, and security report.
 */
export function buildDetailDoc({
  schemaVersion = 2,
  id,
  name,
  pluginName,
  summary,
  iconUrl = null,
  author,
  repoUrl,
  license,
  version,
  minAppVersion,
  release,
  surface,
  categories,
  tags,
  requiresCredentials,
  stats,
  npm = null,
  npmCheckedAt = null,
  scannerVersion,
  scannedAt,
  manifest,
  collisions,
  credentials,
  readmeMarkdown,
  latestReleaseNotes,
  securityReport,
  history,
}) {
  return {
    schemaVersion,
    id,
    name,
    pluginName,
    summary,
    ...(iconUrl ? { iconUrl } : {}),
    author,
    repoUrl,
    license,
    version,
    minAppVersion,
    sha: release.sha,
    release,
    surface,
    categories,
    tags,
    requiresCredentials: Boolean(requiresCredentials),
    stats,
    ...(npm ? { npm } : {}),
    ...(npmCheckedAt ? { npmCheckedAt } : {}),
    scannerVersion,
    scannedAt,
    manifest,
    collisions,
    credentials,
    readmeMarkdown,
    latestReleaseNotes,
    securityReport,
    history,
  };
}

/**
 * Build a slim v2 index entry containing only fields needed for listing cards,
 * search, filtering, and weighted ranking.
 */
export function buildV2IndexEntry(detailDoc, { nowMs = Date.now() } = {}) {
  const name = detailDoc.name || detailDoc.pluginName || detailDoc.id;
  const pluginName = detailDoc.pluginName;
  const hasIcon = Boolean(detailDoc.iconUrl);
  const releaseRef = typeof detailDoc.release?.ref === "string" ? detailDoc.release.ref.trim() : "";
  const hasRelease = Boolean(releaseRef && !/^(main|master)$/i.test(releaseRef));
  const rawSummary = typeof detailDoc.summary === "string" ? detailDoc.summary.trim() : "";
  const summary =
    rawSummary.length > INDEX_SUMMARY_MAX_LEN
      ? `${rawSummary.slice(0, INDEX_SUMMARY_MAX_LEN - 1).trimEnd()}…`
      : rawSummary;

  const entry = {
    id: detailDoc.id,
    name,
    ...(pluginName && pluginName !== name ? { pluginName } : {}),
    summary,
    ...(detailDoc.iconUrl ? { iconUrl: detailDoc.iconUrl } : {}),
    author: buildCompactAuthor(detailDoc.author),
    version: detailDoc.version,
    hasRelease,
    surface: {
      hasSidebarUi: Boolean(detailDoc.surface?.hasSidebarUi),
      components: Array.isArray(detailDoc.surface?.components) ? detailDoc.surface.components : [],
    },
    categories: Array.isArray(detailDoc.categories) ? detailDoc.categories.slice(0, 5) : [],
    tags: selectIndexTags(detailDoc.tags),
    requiresCredentials: Boolean(detailDoc.requiresCredentials),
    stats: {
      stars: detailDoc.stats?.stars || 0,
      pushedAt: detailDoc.stats?.pushedAt || detailDoc.release?.publishedAt || detailDoc.scannedAt,
    },
    ...(detailDoc.npm?.pkg
      ? {
          npm: {
            pkg: detailDoc.npm.pkg,
            weeklyDownloads: detailDoc.npm.weeklyDownloads || 0,
          },
        }
      : {}),
    security: {
      riskTier: detailDoc.securityReport?.riskTier || "unverified",
      capabilities: selectIndexCapabilities(detailDoc.securityReport?.capabilities || []),
      findingCounts: {
        critical: Number.isInteger(detailDoc.securityReport?.findingCounts?.critical)
          ? Math.max(0, detailDoc.securityReport.findingCounts.critical)
          : 0,
        high: Number.isInteger(detailDoc.securityReport?.findingCounts?.high)
          ? Math.max(0, detailDoc.securityReport.findingCounts.high)
          : 0,
        medium: Number.isInteger(detailDoc.securityReport?.findingCounts?.medium)
          ? Math.max(0, detailDoc.securityReport.findingCounts.medium)
          : 0,
        low: Number.isInteger(detailDoc.securityReport?.findingCounts?.low)
          ? Math.max(0, detailDoc.securityReport.findingCounts.low)
          : 0,
      },
    },
  };

  entry.score = computeDefaultScore(
    {
      ...entry,
      release: detailDoc.release,
    },
    { nowMs, hasIcon }
  );

  return entry;
}

/**
 * Upgrade an existing v1 detail JSON + legacy v1 index entry into a self-contained v2 detailDoc.
 */
export function upgradeLegacyDetailToV2({
  prevIndexEntry = null,
  prevDetailDoc,
  statsOverride = null,
  npmOverride = undefined,
  npmCheckedAt = null,
}) {
  const id = prevDetailDoc.id || prevIndexEntry?.id;
  const release = prevDetailDoc.release || prevIndexEntry?.release;
  const stats = statsOverride || prevDetailDoc.stats || prevIndexEntry?.stats || {
    stars: 0,
    forks: 0,
    openIssues: 0,
    pushedAt: prevDetailDoc.scannedAt,
  };
  const findings = prevDetailDoc.securityReport?.findings || [];
  const findingCounts = prevDetailDoc.securityReport?.findingCounts || prevIndexEntry?.security?.findingCounts || {
    critical: findings.filter((f) => f.severity === "critical").length,
    high: findings.filter((f) => f.severity === "high").length,
    medium: findings.filter((f) => f.severity === "medium").length,
    low: findings.filter((f) => f.severity === "low").length,
  };

  const pluginName = prevDetailDoc.pluginName || prevDetailDoc.manifest?.name || prevIndexEntry?.pluginName || id.split("/")[1];
  const name = prevDetailDoc.name || prevDetailDoc.manifest?.displayName || prevIndexEntry?.name || pluginName;
  const npm = npmOverride !== undefined ? npmOverride : prevDetailDoc.npm || prevIndexEntry?.npm || null;

  return buildDetailDoc({
    schemaVersion: 2,
    id,
    name,
    pluginName,
    summary: prevDetailDoc.summary ?? prevIndexEntry?.summary ?? "",
    iconUrl: prevDetailDoc.iconUrl || prevIndexEntry?.iconUrl || null,
    author: prevDetailDoc.author || prevIndexEntry?.author || {
      login: id.split("/")[0],
      avatarUrl: `https://github.com/${id.split("/")[0]}.png`,
      url: `https://github.com/${id.split("/")[0]}`,
    },
    repoUrl: prevDetailDoc.repoUrl || prevIndexEntry?.repoUrl || `https://github.com/${id}`,
    license: prevDetailDoc.license || prevIndexEntry?.license || "UNKNOWN",
    version: prevDetailDoc.version || prevDetailDoc.manifest?.version || prevIndexEntry?.version,
    minAppVersion: prevDetailDoc.minAppVersion ?? prevDetailDoc.manifest?.minAppVersion ?? prevIndexEntry?.minAppVersion ?? null,
    release,
    surface: prevDetailDoc.surface || prevIndexEntry?.surface || { hasSidebarUi: false, uiSlots: [], components: [] },
    categories: prevDetailDoc.categories || prevIndexEntry?.categories || [],
    tags: prevDetailDoc.tags || prevIndexEntry?.tags || [],
    requiresCredentials:
      prevDetailDoc.requiresCredentials ??
      prevIndexEntry?.requiresCredentials ??
      Boolean(
        prevDetailDoc.credentials?.envVars?.some((e) => e.required) ||
          prevDetailDoc.credentials?.oauthProviders?.length > 0
      ),
    stats,
    npm,
    npmCheckedAt: npmCheckedAt || prevDetailDoc.npmCheckedAt || null,
    scannerVersion: prevDetailDoc.scannerVersion,
    scannedAt: prevDetailDoc.scannedAt,
    manifest: prevDetailDoc.manifest,
    collisions: prevDetailDoc.collisions,
    credentials: prevDetailDoc.credentials,
    readmeMarkdown: prevDetailDoc.readmeMarkdown,
    latestReleaseNotes: prevDetailDoc.latestReleaseNotes,
    securityReport: {
      riskTier: prevDetailDoc.securityReport?.riskTier || prevIndexEntry?.security?.riskTier || "unverified",
      capabilities: prevDetailDoc.securityReport?.capabilities || [],
      findingCounts,
      findings,
    },
    history: prevDetailDoc.history || [],
  });
}

/**
 * Build a full v1-compatible single-entry update stub for legacy clients reading index.json.
 */
export function buildLegacyUpdateStubEntry({
  clientRepoId,
  detailDoc = null,
  previousLegacyEntry = null,
  marketplaceClient,
  scannerVersion,
  generatedAt,
}) {
  if (detailDoc) {
    return {
      id: detailDoc.id,
      name: LEGACY_UPDATE_TITLE,
      pluginName: detailDoc.pluginName || detailDoc.manifest?.name || clientRepoId.split("/")[1],
      summary: LEGACY_UPDATE_SUMMARY,
      ...(detailDoc.iconUrl ? { iconUrl: detailDoc.iconUrl } : {}),
      author: detailDoc.author,
      repoUrl: detailDoc.repoUrl || `https://github.com/${detailDoc.id}`,
      license: detailDoc.license || "MIT",
      version: detailDoc.version || marketplaceClient.latestVersion,
      minAppVersion: detailDoc.minAppVersion ?? null,
      release: detailDoc.release,
      surface: detailDoc.surface || { hasSidebarUi: true, uiSlots: ["global"], components: ["mcp_stdio"] },
      categories: detailDoc.categories || [],
      tags: detailDoc.tags || [],
      requiresCredentials: Boolean(detailDoc.requiresCredentials),
      stats: detailDoc.stats,
      security: {
        riskTier: detailDoc.securityReport?.riskTier || "low",
        scannerVersion: detailDoc.scannerVersion || scannerVersion,
        scannedAt: detailDoc.scannedAt || generatedAt,
        capabilities: detailDoc.securityReport?.capabilities || [],
        findingCounts: detailDoc.securityReport?.findingCounts || { critical: 0, high: 0, medium: 0, low: 0 },
      },
      detailPath: `plugins/${detailDoc.id}.json`,
    };
  }

  if (previousLegacyEntry && previousLegacyEntry.id?.toLowerCase() === clientRepoId.toLowerCase()) {
    return {
      ...previousLegacyEntry,
      name: LEGACY_UPDATE_TITLE,
      summary: LEGACY_UPDATE_SUMMARY,
    };
  }

  const [owner, repo] = clientRepoId.split("/");
  const fallbackSha = "0".repeat(40);
  return {
    id: clientRepoId,
    name: LEGACY_UPDATE_TITLE,
    pluginName: repo,
    summary: LEGACY_UPDATE_SUMMARY,
    author: {
      login: owner,
      avatarUrl: `https://github.com/${owner}.png`,
      url: `https://github.com/${owner}`,
    },
    repoUrl: `https://github.com/${clientRepoId}`,
    license: "MIT",
    version: marketplaceClient.latestVersion,
    minAppVersion: null,
    release: {
      ref: `v${marketplaceClient.latestVersion}`,
      sha: fallbackSha,
      tarballUrl: `https://api.github.com/repos/${clientRepoId}/tarball/${fallbackSha}`,
      contentTreeSha256: "0".repeat(64),
      archiveBytes: 1,
      publishedAt: generatedAt,
    },
    surface: {
      hasSidebarUi: true,
      uiSlots: ["global"],
      components: ["mcp_stdio"],
    },
    categories: ["marketplace"],
    tags: ["update-required"],
    requiresCredentials: false,
    stats: {
      stars: 0,
      forks: 0,
      openIssues: 0,
      pushedAt: generatedAt,
    },
    security: {
      riskTier: "low",
      scannerVersion,
      scannedAt: generatedAt,
      capabilities: [],
      findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
    },
    detailPath: `plugins/${clientRepoId}.json`,
  };
}

/**
 * Execute an async worker across an array with bounded concurrency.
 */
export async function runWithConcurrency(items, concurrency, workerFn) {
  const list = Array.isArray(items) ? items : [];
  const limit = Math.max(1, Math.min(Number(concurrency) || 1, list.length || 1));
  let cursor = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (cursor < list.length) {
      const idx = cursor;
      cursor += 1;
      await workerFn(list[idx], idx);
    }
  });
  await Promise.all(workers);
}

/**
 * Race an async operation against an explicit wall-clock deadline with timer cleanup.
 */
export async function withTimeout(promise, timeoutMs, label = "operation") {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timed out after ${timeoutMs}ms (${label})`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Remove stale per-plugin detail JSON files and empty owner directories.
 */
export async function pruneStaleDetails(pluginsDir, activeIds) {
  let owners;
  try {
    owners = await fs.readdir(pluginsDir, { withFileTypes: true });
  } catch (err) {
    if (err.code !== "ENOENT") {
      console.warn(`[prune] Could not read ${pluginsDir}: ${err.message}`);
    }
    return;
  }

  for (const ownerDir of owners) {
    if (!ownerDir.isDirectory()) continue;
    const ownerPath = path.join(pluginsDir, ownerDir.name);
    const repoFiles = await fs.readdir(ownerPath, { withFileTypes: true });
    let remaining = 0;

    for (const file of repoFiles) {
      if (!file.isFile() || !file.name.endsWith(".json")) continue;
      const repoName = file.name.slice(0, -".json".length);
      const id = `${ownerDir.name}/${repoName}`.toLowerCase();
      if (!activeIds.has(id)) {
        await fs.rm(path.join(ownerPath, file.name), { force: true });
        console.log(`[prune] Removed stale detail file for ${ownerDir.name}/${repoName}`);
      } else {
        remaining += 1;
      }
    }

    if (remaining === 0) {
      await fs.rm(ownerPath, { recursive: true, force: true });
    }
  }
}
