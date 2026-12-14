import path from "node:path";
import { validatePinnedIconUrl } from "./icon-resolver.mjs";
import { isValidNpmPackageName } from "./npm-client.mjs";
import {
  COMMIT_SHA_RE,
  DETAIL_PATH_RE,
  readJsonWithStats,
  REPO_ID_RE,
  SEMVER_RE,
  SHA256_RE,
  VALID_COMPONENTS,
  VALID_RISK_TIERS,
  VALID_SEVERITIES,
  VALID_UI_SLOTS,
} from "./validators.mjs";

export const INDEX_WARN_BYTES = 700 * 1024;
export const INDEX_HARD_MAX_BYTES = 950 * 1024;
export const DETAIL_HARD_MAX_BYTES = 512 * 1024;
export const MAX_ARCHIVE_BYTES = 26_214_400; // 25 MB

export function validateMarketplaceClientBlock(v, file, doc) {
  if (doc.marketplaceClient === undefined || doc.marketplaceClient === null) return;
  const mc = doc.marketplaceClient;
  if (typeof mc !== "object") {
    v.error(file, "marketplaceClient", "Expected object");
    return;
  }
  if (!SEMVER_RE.test(mc.latestVersion || "")) {
    v.error(file, "marketplaceClient.latestVersion", `Invalid semver "${mc.latestVersion}"`);
  }
  if (mc.minSupportedVersion && !SEMVER_RE.test(mc.minSupportedVersion)) {
    v.error(file, "marketplaceClient.minSupportedVersion", `Invalid semver "${mc.minSupportedVersion}"`);
  }
  v.assertHttpsUrl(file, "marketplaceClient.releaseUrl", mc.releaseUrl);
}

function validateReleaseBlock(v, file, ctx, id, release) {
  if (!release || typeof release !== "object") {
    v.error(file, ctx, "Expected object");
    return;
  }
  v.assertString(file, `${ctx}.ref`, release.ref);
  if (!COMMIT_SHA_RE.test(release.sha || "")) {
    v.error(file, `${ctx}.sha`, `Expected 40-char or 64-char lowercase hex commit SHA, got "${release.sha}"`);
  }
  const expectedTarball = `https://api.github.com/repos/${id}/tarball/${release.sha}`;
  if (release.tarballUrl !== expectedTarball) {
    v.error(
      file,
      `${ctx}.tarballUrl`,
      `Tarball URL must pin exact commit SHA ("${expectedTarball}"), got "${release.tarballUrl}"`
    );
  }
  if (!SHA256_RE.test(release.contentTreeSha256 || "")) {
    v.error(file, `${ctx}.contentTreeSha256`, "Expected 64-char lowercase hex SHA-256");
  }
  if (!Number.isInteger(release.archiveBytes) || release.archiveBytes <= 0 || release.archiveBytes > MAX_ARCHIVE_BYTES) {
    v.error(file, `${ctx}.archiveBytes`, `Must be an integer in 1..${MAX_ARCHIVE_BYTES}`);
  }
  v.assertIsoDate(file, `${ctx}.publishedAt`, release.publishedAt);
}

/**
 * Validate legacy index.json (schemaVersion 1, single-entry update stub).
 */
export async function validateLegacyIndex(v, publicDir, { blockedRepos, blockedShas }) {
  const file = "index.json";
  const absPath = path.join(publicDir, file);
  let bytes = 0;
  let doc;

  try {
    ({ bytes, data: doc } = await readJsonWithStats(absPath));
  } catch (err) {
    v.error(file, "$", `Missing or invalid JSON: ${err.message}`);
    return { legacyDoc: null, legacyBytes: 0 };
  }

  if (bytes > INDEX_HARD_MAX_BYTES) {
    v.error(
      file,
      "$",
      `Size ${(bytes / 1024).toFixed(1)} KB exceeds hard cap (${INDEX_HARD_MAX_BYTES / 1024} KB for 1 MiB MCP budget)`
    );
  }

  if (doc.schemaVersion !== 1) v.error(file, "schemaVersion", "Must equal 1");
  v.assertIsoDate(file, "generatedAt", doc.generatedAt);
  v.assertString(file, "crawlerVersion", doc.crawlerVersion);
  v.assertString(file, "scannerVersion", doc.scannerVersion);
  validateMarketplaceClientBlock(v, file, doc);

  if (!Array.isArray(doc.plugins)) {
    v.error(file, "plugins", "Expected array");
    return { legacyDoc: null, legacyBytes: bytes };
  }

  if (doc.totalPlugins !== doc.plugins.length) {
    v.error(file, "totalPlugins", `Mismatch: totalPlugins=${doc.totalPlugins} but plugins.length=${doc.plugins.length}`);
  }
  if (doc.plugins.length !== 1) {
    v.error(file, "plugins", `Legacy index.json must contain exactly 1 update-stub entry, got ${doc.plugins.length}`);
  }

  doc.plugins.forEach((p, i) => {
    const ctx = `plugins[${i}]`;
    if (!p || typeof p !== "object") {
      v.error(file, ctx, "Expected object");
      return;
    }
    if (!REPO_ID_RE.test(p.id || "")) {
      v.error(file, `${ctx}.id`, `Invalid owner/repo "${p.id}"`);
    } else {
      const idLower = p.id.toLowerCase();
      if (blockedRepos.has(idLower)) {
        v.error(file, `${ctx}.id`, `Denylisted repository "${p.id}" leaked into index.json`);
      }
      if (p.release?.sha && blockedShas.has(`${idLower}@${String(p.release.sha).toLowerCase()}`)) {
        v.error(file, `${ctx}.release.sha`, `Denylisted SHA "${p.release.sha}" leaked into index.json`);
      }
    }

    v.assertString(file, `${ctx}.name`, p.name);
    v.assertString(file, `${ctx}.summary`, p.summary, { allowEmpty: true });
    if (p.iconUrl !== undefined && p.iconUrl !== null) {
      const iconErr = validatePinnedIconUrl(p.iconUrl, p.id, p.release?.sha);
      if (iconErr) v.error(file, `${ctx}.iconUrl`, iconErr);
    }
    v.assertHttpsUrl(file, `${ctx}.repoUrl`, p.repoUrl, { prefix: "https://github.com/" });
    v.assertString(file, `${ctx}.license`, p.license);
    if (!SEMVER_RE.test(p.version || "")) v.error(file, `${ctx}.version`, `Invalid semver "${p.version}"`);
    if (p.minAppVersion !== null && p.minAppVersion !== undefined && !SEMVER_RE.test(p.minAppVersion)) {
      v.error(file, `${ctx}.minAppVersion`, `Expected null or semver, got "${p.minAppVersion}"`);
    }
    if (!p.author || typeof p.author !== "object") {
      v.error(file, `${ctx}.author`, "Expected object");
    } else {
      v.assertString(file, `${ctx}.author.login`, p.author.login);
      v.assertHttpsUrl(file, `${ctx}.author.avatarUrl`, p.author.avatarUrl);
      v.assertHttpsUrl(file, `${ctx}.author.url`, p.author.url, { prefix: "https://github.com/" });
    }
    validateReleaseBlock(v, file, `${ctx}.release`, p.id, p.release);

    if (!p.surface || typeof p.surface !== "object") {
      v.error(file, `${ctx}.surface`, "Expected object");
    } else {
      if (typeof p.surface.hasSidebarUi !== "boolean") v.error(file, `${ctx}.surface.hasSidebarUi`, "Expected boolean");
      v.assertStringArray(file, `${ctx}.surface.uiSlots`, p.surface.uiSlots, { allowedSet: VALID_UI_SLOTS });
      v.assertStringArray(file, `${ctx}.surface.components`, p.surface.components, { allowedSet: VALID_COMPONENTS });
    }
    v.assertStringArray(file, `${ctx}.categories`, p.categories, { maxLen: 10 });
    v.assertStringArray(file, `${ctx}.tags`, p.tags, { maxLen: 20 });
    if (typeof p.requiresCredentials !== "boolean") v.error(file, `${ctx}.requiresCredentials`, "Expected boolean");

    if (!p.stats || typeof p.stats !== "object") {
      v.error(file, `${ctx}.stats`, "Expected object");
    } else {
      for (const k of ["stars", "forks", "openIssues"]) {
        if (!v.isNonNegInt(p.stats[k])) v.error(file, `${ctx}.stats.${k}`, "Expected non-negative integer");
      }
      v.assertIsoDate(file, `${ctx}.stats.pushedAt`, p.stats.pushedAt);
    }

    if (!p.security || typeof p.security !== "object") {
      v.error(file, `${ctx}.security`, "Expected object");
    } else {
      if (!VALID_RISK_TIERS.has(p.security.riskTier)) v.error(file, `${ctx}.security.riskTier`, `Invalid riskTier "${p.security.riskTier}"`);
      v.assertString(file, `${ctx}.security.scannerVersion`, p.security.scannerVersion);
      v.assertIsoDate(file, `${ctx}.security.scannedAt`, p.security.scannedAt);
      v.assertStringArray(file, `${ctx}.security.capabilities`, p.security.capabilities);
      if (!p.security.findingCounts || typeof p.security.findingCounts !== "object") {
        v.error(file, `${ctx}.security.findingCounts`, "Expected object");
      } else {
        for (const sev of VALID_SEVERITIES) {
          if (!v.isNonNegInt(p.security.findingCounts[sev])) {
            v.error(file, `${ctx}.security.findingCounts.${sev}`, "Expected non-negative integer");
          }
        }
      }
    }

    const expectedDetailPath = `plugins/${p.id}.json`;
    if (!DETAIL_PATH_RE.test(p.detailPath || "") || p.detailPath !== expectedDetailPath) {
      v.error(file, `${ctx}.detailPath`, `Expected "${expectedDetailPath}", got "${p.detailPath}"`);
    }
  });

  return { legacyDoc: doc, legacyBytes: bytes };
}

/**
 * Validate slim index-v2.json (schemaVersion 2).
 */
export async function validateV2Index(v, publicDir, { blockedRepos }) {
  const file = "index-v2.json";
  const absPath = path.join(publicDir, file);
  let bytes = 0;
  let doc;

  try {
    ({ bytes, data: doc } = await readJsonWithStats(absPath));
  } catch (err) {
    v.error(file, "$", `Missing or invalid JSON: ${err.message}`);
    return { v2Doc: null, v2Bytes: 0 };
  }

  if (bytes > INDEX_HARD_MAX_BYTES) {
    v.error(
      file,
      "$",
      `Size ${(bytes / 1024).toFixed(1)} KB exceeds hard cap (${INDEX_HARD_MAX_BYTES / 1024} KB for 1 MiB MCP budget)`
    );
  } else if (bytes > INDEX_WARN_BYTES) {
    v.warn(
      file,
      "$",
      `Size ${(bytes / 1024).toFixed(1)} KB is approaching the 1 MiB MCP tool output cap; consider paginating or sharding`
    );
  }

  if (doc.schemaVersion !== 2) v.error(file, "schemaVersion", "Must equal 2");
  v.assertIsoDate(file, "generatedAt", doc.generatedAt);
  v.assertString(file, "crawlerVersion", doc.crawlerVersion);
  v.assertString(file, "scannerVersion", doc.scannerVersion);
  validateMarketplaceClientBlock(v, file, doc);

  if (!Array.isArray(doc.plugins)) {
    v.error(file, "plugins", "Expected array");
    return { v2Doc: null, v2Bytes: bytes };
  }
  if (doc.totalPlugins !== doc.plugins.length) {
    v.error(file, "totalPlugins", `Mismatch: totalPlugins=${doc.totalPlugins} but plugins.length=${doc.plugins.length}`);
  }

  const seenIds = new Set();
  let prevSortKey = null;

  doc.plugins.forEach((p, i) => {
    const ctx = `plugins[${i}]`;
    if (!p || typeof p !== "object") {
      v.error(file, ctx, "Expected object");
      return;
    }

    if (!REPO_ID_RE.test(p.id || "")) {
      v.error(file, `${ctx}.id`, `Invalid owner/repo "${p.id}"`);
    } else {
      const idLower = p.id.toLowerCase();
      if (seenIds.has(idLower)) v.error(file, `${ctx}.id`, `Duplicate plugin id "${p.id}"`);
      seenIds.add(idLower);

      if (prevSortKey !== null && idLower < prevSortKey) {
        v.error(file, `${ctx}.id`, `Plugins array is not sorted lexicographically ("${p.id}" after "${prevSortKey}")`);
      }
      prevSortKey = idLower;

      if (blockedRepos.has(idLower)) {
        v.error(file, `${ctx}.id`, `Denylisted repository "${p.id}" leaked into index-v2.json`);
      }
    }

    v.assertString(file, `${ctx}.name`, p.name);
    if (p.pluginName !== undefined) v.assertString(file, `${ctx}.pluginName`, p.pluginName);
    v.assertString(file, `${ctx}.summary`, p.summary, { allowEmpty: true });
    if (typeof p.summary === "string" && p.summary.length > 200) {
      v.error(file, `${ctx}.summary`, `Summary exceeds 200 chars (${p.summary.length})`);
    }
    if (p.iconUrl !== undefined && p.iconUrl !== null) {
      v.assertHttpsUrl(file, `${ctx}.iconUrl`, p.iconUrl, {
        prefix: `https://raw.githubusercontent.com/${p.id}/`,
      });
    }
    if (!SEMVER_RE.test(p.version || "")) v.error(file, `${ctx}.version`, `Invalid semver "${p.version}"`);

    if (!p.author || typeof p.author !== "object") {
      v.error(file, `${ctx}.author`, "Expected object");
    } else {
      v.assertString(file, `${ctx}.author.login`, p.author.login);
      if (p.author.avatarUrl !== undefined && p.author.avatarUrl !== null) {
        v.assertHttpsUrl(file, `${ctx}.author.avatarUrl`, p.author.avatarUrl);
      }
    }

    if (!p.surface || typeof p.surface !== "object") {
      v.error(file, `${ctx}.surface`, "Expected object");
    } else {
      if (typeof p.surface.hasSidebarUi !== "boolean") v.error(file, `${ctx}.surface.hasSidebarUi`, "Expected boolean");
      v.assertStringArray(file, `${ctx}.surface.components`, p.surface.components, { allowedSet: VALID_COMPONENTS });
    }

    v.assertStringArray(file, `${ctx}.categories`, p.categories, { maxLen: 5 });
    v.assertStringArray(file, `${ctx}.tags`, p.tags, { maxLen: 10 });
    if (typeof p.requiresCredentials !== "boolean") v.error(file, `${ctx}.requiresCredentials`, "Expected boolean");

    if (!p.stats || typeof p.stats !== "object") {
      v.error(file, `${ctx}.stats`, "Expected object");
    } else {
      if (!v.isNonNegInt(p.stats.stars)) v.error(file, `${ctx}.stats.stars`, "Expected non-negative integer");
      v.assertIsoDate(file, `${ctx}.stats.pushedAt`, p.stats.pushedAt);
    }

    if (p.npm !== undefined && p.npm !== null) {
      if (typeof p.npm !== "object") {
        v.error(file, `${ctx}.npm`, "Expected object");
      } else {
        if (!isValidNpmPackageName(p.npm.pkg)) {
          v.error(file, `${ctx}.npm.pkg`, `Invalid npm package name "${p.npm.pkg}"`);
        }
        if (!v.isNonNegInt(p.npm.weeklyDownloads)) {
          v.error(file, `${ctx}.npm.weeklyDownloads`, "Expected non-negative integer");
        }
      }
    }

    if (typeof p.score !== "number" || !Number.isFinite(p.score) || p.score < 0 || p.score > 100) {
      v.error(file, `${ctx}.score`, `Expected finite score in 0..100, got "${p.score}"`);
    }

    if (!p.security || typeof p.security !== "object") {
      v.error(file, `${ctx}.security`, "Expected object");
    } else {
      if (!VALID_RISK_TIERS.has(p.security.riskTier)) v.error(file, `${ctx}.security.riskTier`, `Invalid riskTier "${p.security.riskTier}"`);
      v.assertStringArray(file, `${ctx}.security.capabilities`, p.security.capabilities, { maxLen: 6 });
      if (p.security.findingCounts !== undefined) {
        if (!p.security.findingCounts || typeof p.security.findingCounts !== "object") {
          v.error(file, `${ctx}.security.findingCounts`, "Expected object");
        } else {
          for (const sev of VALID_SEVERITIES) {
            if (!v.isNonNegInt(p.security.findingCounts[sev])) {
              v.error(file, `${ctx}.security.findingCounts.${sev}`, "Expected non-negative integer");
            }
          }
        }
      }
    }
  });

  return { v2Doc: doc, v2Bytes: bytes };
}

export { validateReleaseBlock };
