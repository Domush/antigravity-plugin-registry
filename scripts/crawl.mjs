#!/usr/bin/env node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeContentTreeSha256,
  downloadAndExtractTarball,
  resolveInsideSandbox,
  stripTopLevelDir,
} from "./lib/archive.mjs";
import { resolveClientRelease } from "./lib/client-release.mjs";
import { createGitHubClient } from "./lib/github-client.mjs";
import { buildPinnedIconUrl } from "./lib/icon-resolver.mjs";
import {
  buildDetailDoc,
  buildLegacyUpdateStubEntry,
  buildV2IndexEntry,
  pruneStaleDetails,
  runWithConcurrency,
  withTimeout,
} from "./lib/index-builders.mjs";
import {
  applyCacheHitDetail,
  loadJsonSafe,
  preservePreviousCatalogEntry,
} from "./lib/crawl-cache.mjs";
import {
  fetchNpmPackageStats,
  readCandidateNpmPackageName,
} from "./lib/npm-client.mjs";
import { fileExists, validateAndParsePlugin } from "./lib/plugin-parser.mjs";
import { translatePluginContent } from "./lib/translator.mjs";
import { scanPluginSecurity } from "./security-scanner.mjs";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const CONFIG = {
  githubToken: process.env.GITHUB_TOKEN || "",
  registryDir: path.resolve(process.env.REGISTRY_DIR || "./registry-data/public"),
  denylistPath: path.resolve(process.env.DENYLIST_PATH || "./config/denylist.json"),
  clientReleasePath: path.resolve(process.env.CLIENT_RELEASE_PATH || "./config/client-release.json"),
  forceRescan: process.env.FORCE_RESCAN === "true",
  autoTranslate: process.env.AUTO_TRANSLATE !== "false",
  targetRepo: (process.env.TARGET_REPO || "").trim(),
  summaryPath: (process.env.CRAWL_SUMMARY_PATH || "").trim(),
  topics: ["agy-plugin", "antigravity-plugin"],
  crawlerVersion: "2.0.0",
  scannerVersion: "1.4.0",
  schemaVersion: 2,
  maxArchiveBytes: Number(process.env.MAX_ARCHIVE_BYTES || 25 * 1024 * 1024), // 25 MB compressed
  maxUncompressedBytes: 50 * 1024 * 1024, // 50 MB uncompressed
  maxFiles: 5000,
  maxReadmeBytes: 32 * 1024,
  maxHistoryEntries: 10,
  scanConcurrency: Math.max(1, Math.min(12, Number(process.env.SCAN_CONCURRENCY || 6) || 6)),
  repoTimeoutMs: Math.max(15_000, Number(process.env.REPO_TIMEOUT_MS || 150_000) || 150_000),
  crawlTimeBudgetMs: Math.max(0, Number(process.env.CRAWL_TIME_BUDGET_MS ?? 90 * 60 * 1000) || 0),
  searchStartDate: "2024-01-01",
  userAgent: "agy-plugin-registry-crawler/2.0.0",
};

const gh = createGitHubClient({
  githubToken: CONFIG.githubToken,
  userAgent: CONFIG.userAgent,
  topics: CONFIG.topics,
  searchStartDate: CONFIG.searchStartDate,
});

// ---------------------------------------------------------------------------
// Security Scanner Hook
// ---------------------------------------------------------------------------
async function runSecurityScan({ sandboxDir, files = [], parsed, repoFullName, sha, skipSemgrep = false }) {
  return scanPluginSecurity({
    sandboxDir,
    files,
    parsed,
    repoFullName,
    sha,
    scannerVersion: CONFIG.scannerVersion,
    skipSemgrep,
  });
}

// ---------------------------------------------------------------------------
// State Persistence, Summary Hook & Stale File Pruning
// ---------------------------------------------------------------------------
async function loadClientReleasePolicy(filePath) {
  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (err) {
    throw new Error(`Could not read client release policy ${filePath}: ${err.message}`, { cause: err });
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Malformed JSON in client release policy ${filePath}: ${err.message}`, { cause: err });
  }
}

async function writeTargetSummary(payload) {
  if (!CONFIG.summaryPath) return;
  await fs.writeFile(CONFIG.summaryPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

function buildSummaryDetail(detailDoc) {
  if (!detailDoc) return undefined;
  return {
    repoUrl: detailDoc.repoUrl,
    release: detailDoc.release,
    surface: detailDoc.surface,
  };
}

// ---------------------------------------------------------------------------
// Main Pipeline
// ---------------------------------------------------------------------------
async function main() {
  const legacyIndexPath = path.join(CONFIG.registryDir, "index.json");
  const v2IndexPath = path.join(CONFIG.registryDir, "index-v2.json");
  const pluginsDir = path.join(CONFIG.registryDir, "plugins");
  await fs.mkdir(pluginsDir, { recursive: true });

  const denylist = await loadJsonSafe(CONFIG.denylistPath, { blockedRepos: [], blockedShas: [] });
  const blockedRepos = new Set((denylist.blockedRepos || []).map((b) => b.id.toLowerCase()));
  const blockedShas = new Set(
    (denylist.blockedShas || []).map((b) => `${b.id.toLowerCase()}@${b.sha.toLowerCase()}`)
  );

  const prevLegacyIndex = await loadJsonSafe(legacyIndexPath, { plugins: [] });
  const prevV2Index = await loadJsonSafe(v2IndexPath, null);
  const prevLegacyMap = new Map((prevLegacyIndex.plugins || []).map((p) => [p.id.toLowerCase(), p]));
  const prevV2Map = new Map(((prevV2Index?.plugins) || []).map((p) => [p.id.toLowerCase(), p]));

  const clientReleasePolicy = await loadClientReleasePolicy(CONFIG.clientReleasePath);
  const clientRepoId = clientReleasePolicy.repo.trim();
  const marketplaceClient = await resolveClientRelease({
    policy: clientReleasePolicy,
    githubJson: gh.githubJson,
    previousClientRelease: prevV2Index?.marketplaceClient || prevLegacyIndex.marketplaceClient,
  });

  const discovered = await gh.discoverRepositories(CONFIG.targetRepo);
  console.log(`[discover] Found ${discovered.length} candidate repositories`);

  // In single-repo mode, preserve all unrelated existing plugins from index-v2.json
  const nextPluginsMap = CONFIG.targetRepo ? new Map(prevV2Map) : new Map();

  const nonBlockedRepos = discovered.filter((r) => !blockedRepos.has(r.full_name.toLowerCase()));
  const prefetchedTargets = await gh.resolveTargetReleasesBatch(nonBlockedRepos);
  console.log(`[discover] Batch-resolved ${prefetchedTargets.size}/${nonBlockedRepos.length} target releases via GraphQL`);

  const crawlStartedAt = Date.now();
  const counters = { processed: 0, cached: 0, scanned: 0, preserved: 0, errors: 0 };
  const recordProgress = () => {
    counters.processed += 1;
    if (counters.processed % 25 === 0 || counters.processed === discovered.length) {
      const elapsedSec = Math.round((Date.now() - crawlStartedAt) / 1000);
      console.log(
        `[progress] ${counters.processed}/${discovered.length} (${elapsedSec}s: cached=${counters.cached}, scanned=${counters.scanned}, preserved=${counters.preserved}, errors=${counters.errors})`
      );
    }
  };

  await runWithConcurrency(discovered, CONFIG.scanConcurrency, async (repo) => {
    const id = repo.full_name;
    const idKey = id.toLowerCase();
    try {
      await withTimeout(processRepo(repo, id, idKey), CONFIG.repoTimeoutMs, id);
    } catch (err) {
      counters.errors += 1;
      console.error(`[error] Skipping ${id}: ${err.message}`);
      const detailAbsPath = path.join(CONFIG.registryDir, "plugins", ...id.split("/")) + ".json";
      const kept = await preservePreviousCatalogEntry({
        id,
        idKey,
        detailAbsPath,
        prevV2Map,
        nextPluginsMap,
        blockedRepos,
        blockedShas,
        schemaVersion: CONFIG.schemaVersion,
      });
      if (kept) {
        console.warn(`[preserve] Retained previous catalog entry for ${id} after transient error`);
      }
      if (CONFIG.targetRepo) {
        await writeTargetSummary({ status: "error", id, reason: err.message });
      }
    } finally {
      recordProgress();
    }
  });

  async function processRepo(repo, id, idKey) {
    if (blockedRepos.has(idKey)) {
      console.log(`[skip] ${id} is in denylist.blockedRepos`);
      nextPluginsMap.delete(idKey);
      if (CONFIG.targetRepo) {
        await writeTargetSummary({ status: "blocked", id, reason: "Repository or target SHA is listed in denylist.json." });
      }
      return;
    }

    const target = prefetchedTargets.get(idKey) || (await gh.resolveTargetRelease(repo));

      if (blockedShas.has(`${idKey}@${target.sha.toLowerCase()}`)) {
        console.log(`[skip] ${id}@${target.sha.slice(0, 8)} is in denylist.blockedShas`);
        nextPluginsMap.delete(idKey);
        if (CONFIG.targetRepo) {
          await writeTargetSummary({ status: "blocked", id, reason: "Repository or target SHA is listed in denylist.json." });
        }
        return;
      }

      const detailRelPath = `plugins/${id}.json`;
      const detailAbsPath = path.join(CONFIG.registryDir, ...detailRelPath.split("/"));
      const prevDetail = await loadJsonSafe(detailAbsPath, null);
      const prevLegacy = prevLegacyMap.get(idKey);
      const prevSha = prevDetail?.release?.sha || prevDetail?.sha || prevLegacy?.release?.sha;

      const isCacheHit =
        !CONFIG.forceRescan &&
        prevDetail &&
        prevSha === target.sha &&
        prevDetail.scannerVersion === CONFIG.scannerVersion &&
        (prevDetail.schemaVersion === CONFIG.schemaVersion || Boolean(prevDetail.release || prevLegacy?.release));

      if (isCacheHit) {
        counters.cached += 1;
        console.log(`[cache-hit] ${id}@${target.sha.slice(0, 8)} (refreshing stats & npm)`);
        const cachedV2Entry = await applyCacheHitDetail({
          repo,
          id,
          target,
          detailAbsPath,
          prevDetail,
          prevLegacy,
          schemaVersion: CONFIG.schemaVersion,
        });
        nextPluginsMap.set(idKey, cachedV2Entry);
        if (CONFIG.targetRepo) {
          const cachedDetail = await loadJsonSafe(detailAbsPath, prevDetail);
          await writeTargetSummary({
            status: "cached",
            id,
            indexEntry: cachedV2Entry,
            detail: buildSummaryDetail(cachedDetail),
            findings: cachedDetail?.securityReport?.findings || [],
          });
        }
        return;
      }

      if (
        !CONFIG.targetRepo &&
        CONFIG.crawlTimeBudgetMs > 0 &&
        Date.now() - crawlStartedAt >= CONFIG.crawlTimeBudgetMs
      ) {
        const prevEntry = prevV2Map.get(idKey);
        if (
          prevEntry &&
          prevDetail?.schemaVersion === CONFIG.schemaVersion &&
          (!prevSha || !blockedShas.has(`${idKey}@${prevSha}`))
        ) {
          counters.preserved += 1;
          nextPluginsMap.set(idKey, prevEntry);
          return;
        }
      }

      // Cache miss: download, extract, hash, validate, and scan inside isolated temp dir
      counters.scanned += 1;
      console.log(`[scan] ${id}@${target.sha.slice(0, 8)} (${target.ref})`);
      const tarballUrl = `${gh.apiBase}/repos/${id}/tarball/${target.sha}`;
      const sandboxDir = await fs.mkdtemp(path.join(os.tmpdir(), "agy-crawl-"));

      try {
        const { archiveBytes } = await downloadAndExtractTarball(tarballUrl, sandboxDir, {
          githubFetchFn: gh.githubFetch,
          maxArchiveBytes: CONFIG.maxArchiveBytes,
          maxUncompressedBytes: CONFIG.maxUncompressedBytes,
          maxFiles: CONFIG.maxFiles,
        });
        const { contentTreeSha256, files } = await computeContentTreeSha256(sandboxDir);
        const parsed = await validateAndParsePlugin(sandboxDir, files, repo, {
          topics: CONFIG.topics,
          maxReadmeBytes: CONFIG.maxReadmeBytes,
        });

        if (!parsed.valid) {
          console.log(`[reject] ${id}: ${parsed.reason}`);
          nextPluginsMap.delete(idKey);
          if (CONFIG.targetRepo) {
            await writeTargetSummary({ status: "rejected", id, reason: parsed.reason });
          }
          return;
        }

        const [security, candidateNpmPkg] = await Promise.all([
          runSecurityScan({
            sandboxDir,
            files,
            parsed,
            repoFullName: id,
            sha: target.sha,
          }),
          readCandidateNpmPackageName(sandboxDir),
        ]);

        const npmData = candidateNpmPkg
          ? await fetchNpmPackageStats({ packageName: candidateNpmPkg, repoFullName: id })
          : null;
        const npmCheckedAt = new Date().toISOString();

        // Preserve rolling version/capability history for update permission-diff UI
        const historyEntry = {
          version: parsed.manifest.version,
          sha: target.sha,
          scannedAt: security.scannedAt,
          riskTier: security.riskTier,
          capabilities: security.capabilities,
        };
        const history = [
          historyEntry,
          ...((prevDetail?.history) || []).filter((h) => h.sha !== target.sha),
        ].slice(0, CONFIG.maxHistoryEntries);

        const rawSummary =
          typeof parsed.manifest.description === "string" && parsed.manifest.description.trim()
            ? parsed.manifest.description
            : typeof repo.description === "string"
              ? repo.description
              : "";
        const localized = CONFIG.autoTranslate
          ? await translatePluginContent({
              summary: rawSummary,
              readmeMarkdown: parsed.readmeMarkdown,
              skills: parsed.skills,
              agents: parsed.agents,
              maxReadmeBytes: CONFIG.maxReadmeBytes,
            })
          : {
              summary: rawSummary.slice(0, 240),
              readmeMarkdown: parsed.readmeMarkdown,
              skills: parsed.skills,
              agents: parsed.agents,
              translatedFields: [],
            };
        if (localized.translatedFields.length > 0) {
          console.log(`[translate] ${id}: translated ${localized.translatedFields.join(", ")} to English`);
        }

        const rawMinApp = parsed.manifest.minAppVersion;
        const minAppVersion =
          typeof rawMinApp === "string" && rawMinApp.length > 0
            ? rawMinApp
            : parsed.surface.hasSidebarUi
              ? "2.34.0"
              : null;

        const iconUrl = buildPinnedIconUrl(id, target.sha, parsed.iconPath);
        const requiresCredentials =
          parsed.credentials.envVars.some((e) => e.required) ||
          parsed.credentials.oauthProviders.length > 0;

        const detailDoc = buildDetailDoc({
          schemaVersion: CONFIG.schemaVersion,
          id,
          name: parsed.displayName,
          pluginName: parsed.pluginName,
          summary: localized.summary,
          iconUrl,
          author: {
            login: repo.owner.login,
            avatarUrl: repo.owner.avatar_url,
            url: repo.owner.html_url,
          },
          repoUrl: repo.html_url,
          license: repo.license?.spdx_id || "UNKNOWN",
          version: parsed.manifest.version,
          minAppVersion,
          release: {
            ref: target.ref,
            sha: target.sha,
            tarballUrl,
            contentTreeSha256,
            archiveBytes,
            publishedAt: target.publishedAt,
          },
          surface: parsed.surface,
          categories: parsed.categories,
          tags: parsed.tags,
          requiresCredentials,
          stats: {
            stars: repo.stargazers_count || 0,
            forks: repo.forks_count || 0,
            openIssues: repo.open_issues_count || 0,
            pushedAt: repo.pushed_at,
          },
          npm: npmData,
          npmCheckedAt,
          scannerVersion: security.scannerVersion,
          scannedAt: security.scannedAt,
          manifest: {
            manifestPath: parsed.manifestPath,
            name: parsed.pluginName,
            displayName: parsed.displayName,
            version: parsed.manifest.version,
            minAppVersion,
            mcpServers: parsed.mcpServers,
            hooks: parsed.hooks.commandHooks,
            skills: localized.skills,
            agents: localized.agents,
          },
          collisions: parsed.collisions,
          credentials: parsed.credentials,
          readmeMarkdown: localized.readmeMarkdown,
          latestReleaseNotes: target.releaseNotes,
          securityReport: {
            riskTier: security.riskTier,
            capabilities: security.capabilities,
            findingCounts: security.findingCounts,
            findings: security.findings,
          },
          history,
        });

        await fs.mkdir(path.dirname(detailAbsPath), { recursive: true });
        await fs.writeFile(detailAbsPath, JSON.stringify(detailDoc, null, 2) + "\n", "utf8");

        const v2Entry = buildV2IndexEntry(detailDoc);
        nextPluginsMap.set(idKey, v2Entry);

        if (CONFIG.targetRepo) {
          await writeTargetSummary({
            status: "indexed",
            id,
            indexEntry: v2Entry,
            detail: buildSummaryDetail(detailDoc),
            findings: security.findings,
          });
        }
      } finally {
        await fs.rm(sandboxDir, { recursive: true, force: true });
      }
  }

  // Sort deterministically by ID so registry-data commits produce clean diffs
  const plugins = [...nextPluginsMap.values()].sort((a, b) =>
    a.id.toLowerCase() < b.id.toLowerCase() ? -1 : a.id.toLowerCase() > b.id.toLowerCase() ? 1 : 0
  );

  const generatedAt = new Date().toISOString();
  const nextV2Index = {
    schemaVersion: CONFIG.schemaVersion,
    generatedAt,
    crawlerVersion: CONFIG.crawlerVersion,
    scannerVersion: CONFIG.scannerVersion,
    totalPlugins: plugins.length,
    marketplaceClient,
    plugins,
  };

  await fs.writeFile(v2IndexPath, JSON.stringify(nextV2Index) + "\n", "utf8");

  // Publish single-entry schemaVersion 1 stub so legacy clients see only the marketplace update prompt
  const clientDetailPath = path.join(CONFIG.registryDir, "plugins", ...clientRepoId.split("/")) + ".json";
  const clientDetailDoc = await loadJsonSafe(clientDetailPath, null);
  const legacyStubEntry = buildLegacyUpdateStubEntry({
    clientRepoId,
    detailDoc: clientDetailDoc,
    previousLegacyEntry: prevLegacyMap.get(clientRepoId.toLowerCase()) || null,
    marketplaceClient,
    scannerVersion: CONFIG.scannerVersion,
    generatedAt,
  });
  const nextLegacyIndex = {
    schemaVersion: 1,
    generatedAt,
    crawlerVersion: CONFIG.crawlerVersion,
    scannerVersion: CONFIG.scannerVersion,
    totalPlugins: 1,
    marketplaceClient,
    plugins: [legacyStubEntry],
  };

  await fs.writeFile(legacyIndexPath, JSON.stringify(nextLegacyIndex) + "\n", "utf8");

  await pruneStaleDetails(pluginsDir, new Set(nextPluginsMap.keys()));

  console.log(`[done] Published ${plugins.length} valid plugins to ${v2IndexPath} (+ 1-entry legacy stub at ${legacyIndexPath})`);
}

export {
  computeContentTreeSha256,
  resolveInsideSandbox,
  runSecurityScan,
  stripTopLevelDir,
  validateAndParsePlugin,
};

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error("[fatal]", err);
    process.exitCode = 1;
  });
}
