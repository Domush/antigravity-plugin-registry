import fs from "node:fs/promises";
import path from "node:path";

const NPM_NAME_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_REFRESH_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Validate npm package name syntax and length bounds.
 */
export function isValidNpmPackageName(name) {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 214 &&
    NPM_NAME_RE.test(name)
  );
}

/**
 * Extract an owner/repo identifier from a GitHub repository URL or shorthand.
 */
export function extractGitHubRepoIdFromUrl(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const normalized = trimmed
    .replace(/^git\+/, "")
    .replace(/^git@github\.com:/i, "https://github.com/")
    .replace(/^ssh:\/\/git@github\.com\//i, "https://github.com/")
    .replace(/^github:/i, "https://github.com/");

  try {
    const parsed = new URL(normalized);
    if (!/^(?:www\.)?github\.com$/i.test(parsed.hostname)) return null;
    const parts = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    if (!owner || !repo) return null;
    return `${owner}/${repo}`.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Confirm that npm registry metadata links back to the crawled GitHub repository.
 */
export function doesNpmMetadataMatchRepo(pkgMetadata, repoFullName) {
  if (!pkgMetadata || typeof pkgMetadata !== "object" || typeof repoFullName !== "string") {
    return false;
  }
  const target = repoFullName.trim().toLowerCase();
  if (!target) return false;

  const candidates = [
    typeof pkgMetadata.repository === "string"
      ? pkgMetadata.repository
      : pkgMetadata.repository?.url,
    pkgMetadata.homepage,
    pkgMetadata.bugs?.url,
  ];

  return candidates.some((url) => extractGitHubRepoIdFromUrl(url) === target);
}

/**
 * Read a candidate public npm package name from sandboxDir/package.json.
 */
export async function readCandidateNpmPackageName(sandboxDir) {
  if (!sandboxDir) return null;
  let raw;
  try {
    raw = await fs.readFile(path.join(sandboxDir, "package.json"), "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    return null;
  }

  try {
    const pkg = JSON.parse(raw);
    if (!pkg || typeof pkg !== "object" || pkg.private === true) return null;
    const candidate = typeof pkg.name === "string" ? pkg.name.trim() : "";
    return isValidNpmPackageName(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (res.status === 404) return { status: 404, data: null };
    if (!res.ok) return { status: res.status, data: null };
    return { status: res.status, data: await res.json() };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function encodeNpmPkg(pkgName) {
  return pkgName.startsWith("@")
    ? `@${encodeURIComponent(pkgName.slice(1))}`
    : encodeURIComponent(pkgName);
}

/**
 * Fetch npm availability and last-week download counts for a verified GitHub-linked package.
 */
export async function fetchNpmPackageStats({
  packageName,
  repoFullName,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  nowIso = new Date().toISOString(),
}) {
  if (!isValidNpmPackageName(packageName) || typeof repoFullName !== "string" || !repoFullName.trim()) {
    return null;
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("fetchNpmPackageStats requires a valid fetch implementation.");
  }

  const encoded = encodeNpmPkg(packageName);
  const reg = await fetchJsonWithTimeout(`https://registry.npmjs.org/${encoded}`, fetchImpl, timeoutMs);
  if (!reg.data || !doesNpmMetadataMatchRepo(reg.data, repoFullName)) {
    return null;
  }

  const dl = await fetchJsonWithTimeout(
    `https://api.npmjs.org/downloads/point/last-week/${encoded}`,
    fetchImpl,
    timeoutMs
  );
  const weeklyDownloads =
    Number.isInteger(dl.data?.downloads) && dl.data.downloads >= 0 ? dl.data.downloads : 0;

  return {
    pkg: packageName,
    weeklyDownloads,
    fetchedAt: nowIso,
  };
}

/**
 * Refresh npm weekly download counts on incremental cache hits when stale.
 */
export async function refreshNpmDownloadsIfStale({
  prevNpm,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now(),
  maxAgeMs = DEFAULT_REFRESH_AGE_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!prevNpm || !isValidNpmPackageName(prevNpm.pkg)) return null;

  const fetchedMs = Date.parse(prevNpm.fetchedAt || "");
  if (!Number.isNaN(fetchedMs) && nowMs - fetchedMs < maxAgeMs) {
    return prevNpm;
  }

  const encoded = encodeNpmPkg(prevNpm.pkg);
  const dl = await fetchJsonWithTimeout(
    `https://api.npmjs.org/downloads/point/last-week/${encoded}`,
    fetchImpl,
    timeoutMs
  );
  if (!dl.data || !Number.isInteger(dl.data.downloads) || dl.data.downloads < 0) {
    return prevNpm;
  }

  return {
    pkg: prevNpm.pkg,
    weeklyDownloads: dl.data.downloads,
    fetchedAt: new Date(nowMs).toISOString(),
  };
}

/**
 * Fetch a repository's root package.json directly from raw.githubusercontent.com
 * to backfill npm package detection on incremental cache hits without tarball scans.
 */
export async function fetchCandidateNpmPackageNameFromGitHub({
  repoFullName,
  sha,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (typeof repoFullName !== "string" || !repoFullName.includes("/") || typeof sha !== "string" || !sha) {
    return null;
  }
  const url = `https://raw.githubusercontent.com/${repoFullName}/${encodeURIComponent(sha)}/package.json`;
  const res = await fetchJsonWithTimeout(url, fetchImpl, timeoutMs);
  const pkg = res.data;
  if (!pkg || typeof pkg !== "object" || pkg.private === true) return null;
  const candidate = typeof pkg.name === "string" ? pkg.name.trim() : "";
  return isValidNpmPackageName(candidate) ? candidate : null;
}

/**
 * Refresh existing npm downloads when stale, or backfill npm metadata once
 * on incremental cache hits when `npmCheckedAt` has not yet been recorded.
 */
export async function resolveNpmStatsForCacheHit({
  prevDetail,
  repoFullName,
  sha,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now(),
}) {
  const nowIso = new Date(nowMs).toISOString();
  if (prevDetail?.npm) {
    const refreshed = await refreshNpmDownloadsIfStale({
      prevNpm: prevDetail.npm,
      fetchImpl,
      nowMs,
    });
    return {
      npm: refreshed,
      npmCheckedAt: prevDetail.npmCheckedAt || nowIso,
    };
  }

  if (prevDetail?.npmCheckedAt) {
    return { npm: null, npmCheckedAt: prevDetail.npmCheckedAt };
  }

  const candidatePkg = await fetchCandidateNpmPackageNameFromGitHub({
    repoFullName,
    sha,
    fetchImpl,
  });
  if (!candidatePkg) {
    return { npm: null, npmCheckedAt: nowIso };
  }

  const npmData = await fetchNpmPackageStats({
    packageName: candidatePkg,
    repoFullName,
    fetchImpl,
    nowIso,
  });
  return { npm: npmData, npmCheckedAt: nowIso };
}
