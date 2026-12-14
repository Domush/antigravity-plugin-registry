import fs from "node:fs/promises";
import { resolveNpmStatsForCacheHit } from "./npm-client.mjs";
import { buildV2IndexEntry, upgradeLegacyDetailToV2 } from "./index-builders.mjs";

export async function loadJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") {
      console.warn(`[state] Could not read ${filePath}: ${err.message}`);
    }
    return fallback;
  }
}

/**
 * Refresh lightweight stats and npm counts on an unchanged plugin detail file.
 */
export async function applyCacheHitDetail({
  repo,
  id,
  target,
  detailAbsPath,
  prevDetail,
  prevLegacy,
  schemaVersion,
}) {
  const freshStats = {
    stars: repo.stargazers_count || 0,
    forks: repo.forks_count || 0,
    openIssues: repo.open_issues_count || 0,
    pushedAt: repo.pushed_at,
  };
  const { npm: refreshedNpm, npmCheckedAt } = await resolveNpmStatsForCacheHit({
    prevDetail,
    repoFullName: id,
    sha: target.sha,
  });

  const nextDetailDoc =
    prevDetail.schemaVersion !== schemaVersion
      ? upgradeLegacyDetailToV2({
          prevIndexEntry: prevLegacy,
          prevDetailDoc: prevDetail,
          statsOverride: freshStats,
          npmOverride: refreshedNpm,
          npmCheckedAt,
        })
      : {
          ...prevDetail,
          stats: freshStats,
          npmCheckedAt,
          ...(refreshedNpm ? { npm: refreshedNpm } : {}),
        };

  const statsChanged = JSON.stringify(prevDetail.stats) !== JSON.stringify(freshStats);
  const npmChanged =
    JSON.stringify(prevDetail.npm || null) !== JSON.stringify(refreshedNpm) ||
    prevDetail.npmCheckedAt !== npmCheckedAt;
  if (prevDetail.schemaVersion !== schemaVersion || statsChanged || npmChanged) {
    await fs.writeFile(detailAbsPath, JSON.stringify(nextDetailDoc, null, 2) + "\n", "utf8");
  }

  return buildV2IndexEntry(nextDetailDoc);
}

/**
 * Retain an existing valid catalog entry when a repository cannot be refreshed in time.
 */
export async function preservePreviousCatalogEntry({
  id,
  idKey,
  detailAbsPath,
  prevV2Map,
  nextPluginsMap,
  blockedRepos,
  blockedShas,
  schemaVersion,
}) {
  const prevEntry = prevV2Map.get(idKey);
  if (!prevEntry || blockedRepos.has(idKey)) return false;
  const prevDetail = await loadJsonSafe(detailAbsPath, null);
  const prevSha = String(prevDetail?.release?.sha || prevDetail?.sha || "").toLowerCase();
  if (
    prevDetail?.schemaVersion === schemaVersion &&
    (!prevSha || !blockedShas.has(`${idKey}@${prevSha}`))
  ) {
    nextPluginsMap.set(idKey, prevEntry);
    return true;
  }
  return false;
}
