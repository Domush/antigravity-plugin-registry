#!/usr/bin/env node
import path from "node:path";
import { validatePinnedIconUrl } from "./lib/icon-resolver.mjs";
import { isValidNpmPackageName } from "./lib/npm-client.mjs";
import {
  DETAIL_HARD_MAX_BYTES,
  validateLegacyIndex,
  validateReleaseBlock,
  validateV2Index,
} from "./lib/output-validators.mjs";
import {
  collectAllFiles,
  COMMIT_SHA_RE,
  readJsonWithStats,
  SEMVER_RE,
  VALID_COMPONENTS,
  VALID_FINDING_LAYERS,
  VALID_RISK_TIERS,
  VALID_SEVERITIES,
  VALID_TRANSPORTS,
  VALID_UI_SLOTS,
  validateDenylist,
  Validator,
} from "./lib/validators.mjs";

const PUBLIC_DIR = path.resolve(process.argv[2] || "./registry-data/public");
const IS_GITHUB_ACTIONS = process.env.GITHUB_ACTIONS === "true";

/**
 * Validate a v2 per-plugin detail document and verify parity with its index-v2.json entry.
 */
async function validatePluginDetailV2(v, indexEntry, { blockedShas }) {
  const relPath = `plugins/${indexEntry.id}.json`;
  const absPath = path.join(PUBLIC_DIR, ...relPath.split("/"));

  let bytes = 0;
  let doc;
  try {
    ({ bytes, data: doc } = await readJsonWithStats(absPath));
  } catch (err) {
    v.error(relPath, "$", `Referenced by index-v2.json but missing or invalid JSON: ${err.message}`);
    return;
  }

  if (bytes > DETAIL_HARD_MAX_BYTES) {
    v.error(relPath, "$", `Detail JSON size ${(bytes / 1024).toFixed(1)} KB exceeds ${DETAIL_HARD_MAX_BYTES / 1024} KB cap`);
  }

  if (doc.schemaVersion !== 2) v.error(relPath, "schemaVersion", "Must equal 2");
  if (doc.id !== indexEntry.id) v.error(relPath, "id", `Mismatch with index-v2.json ("${indexEntry.id}")`);
  v.assertString(relPath, "scannerVersion", doc.scannerVersion);
  v.assertIsoDate(relPath, "scannedAt", doc.scannedAt);
  v.assertHttpsUrl(relPath, "repoUrl", doc.repoUrl, { prefix: "https://github.com/" });
  v.assertString(relPath, "license", doc.license);

  validateReleaseBlock(v, relPath, "release", indexEntry.id, doc.release);
  if (doc.sha !== doc.release?.sha) {
    v.error(relPath, "sha", `Mismatch with release.sha ("${doc.release?.sha}")`);
  }
  if (
    doc.release?.sha &&
    blockedShas.has(`${indexEntry.id.toLowerCase()}@${String(doc.release.sha).toLowerCase()}`)
  ) {
    v.error(relPath, "release.sha", `Denylisted SHA "${doc.release.sha}" leaked into detail JSON`);
  }

  if (indexEntry.iconUrl) {
    const idxIconErr = validatePinnedIconUrl(indexEntry.iconUrl, indexEntry.id, doc.release?.sha);
    if (idxIconErr) v.error(relPath, "iconUrl (index-v2)", idxIconErr);
    if (doc.iconUrl !== indexEntry.iconUrl) {
      v.error(relPath, "iconUrl", "Mismatch with index-v2.json iconUrl");
    }
  } else if (doc.iconUrl !== undefined && doc.iconUrl !== null) {
    const docIconErr = validatePinnedIconUrl(doc.iconUrl, indexEntry.id, doc.release?.sha);
    if (docIconErr) v.error(relPath, "iconUrl", docIconErr);
  }

  if (!doc.author || typeof doc.author !== "object") {
    v.error(relPath, "author", "Expected object");
  } else {
    v.assertString(relPath, "author.login", doc.author.login);
    v.assertHttpsUrl(relPath, "author.avatarUrl", doc.author.avatarUrl);
    v.assertHttpsUrl(relPath, "author.url", doc.author.url, { prefix: "https://github.com/" });
    if (doc.author.login !== indexEntry.author?.login) {
      v.error(relPath, "author.login", "Mismatch with index-v2.json author.login");
    }
  }

  if (!doc.surface || typeof doc.surface !== "object") {
    v.error(relPath, "surface", "Expected object");
  } else {
    if (typeof doc.surface.hasSidebarUi !== "boolean") v.error(relPath, "surface.hasSidebarUi", "Expected boolean");
    v.assertStringArray(relPath, "surface.uiSlots", doc.surface.uiSlots, { allowedSet: VALID_UI_SLOTS });
    v.assertStringArray(relPath, "surface.components", doc.surface.components, { allowedSet: VALID_COMPONENTS });
  }

  if (!doc.stats || typeof doc.stats !== "object") {
    v.error(relPath, "stats", "Expected object");
  } else {
    for (const k of ["stars", "forks", "openIssues"]) {
      if (!v.isNonNegInt(doc.stats[k])) v.error(relPath, `stats.${k}`, "Expected non-negative integer");
    }
    v.assertIsoDate(relPath, "stats.pushedAt", doc.stats.pushedAt);
    if (doc.stats.stars !== indexEntry.stats?.stars) {
      v.error(relPath, "stats.stars", "Mismatch with index-v2.json stats.stars");
    }
    if (doc.stats.pushedAt !== indexEntry.stats?.pushedAt) {
      v.error(relPath, "stats.pushedAt", "Mismatch with index-v2.json stats.pushedAt");
    }
  }

  if (indexEntry.npm) {
    if (!doc.npm || doc.npm.pkg !== indexEntry.npm.pkg || doc.npm.weeklyDownloads !== indexEntry.npm.weeklyDownloads) {
      v.error(relPath, "npm", "Mismatch with index-v2.json npm metadata");
    }
  } else if (doc.npm !== undefined && doc.npm !== null) {
    if (!isValidNpmPackageName(doc.npm.pkg)) v.error(relPath, "npm.pkg", "Invalid npm package name");
  }

  if (!doc.manifest || typeof doc.manifest !== "object") {
    v.error(relPath, "manifest", "Expected object");
  } else {
    v.assertString(relPath, "manifest.manifestPath", doc.manifest.manifestPath);
    v.assertString(relPath, "manifest.name", doc.manifest.name);
    if (doc.manifest.version !== indexEntry.version) {
      v.error(relPath, "manifest.version", `Mismatch with index-v2.json version ("${indexEntry.version}")`);
    }
    if (!Array.isArray(doc.manifest.mcpServers)) {
      v.error(relPath, "manifest.mcpServers", "Expected array");
    } else {
      doc.manifest.mcpServers.forEach((srv, i) => {
        const p = `manifest.mcpServers[${i}]`;
        v.assertString(relPath, `${p}.name`, srv?.name);
        if (!VALID_TRANSPORTS.has(srv?.transport)) {
          v.error(relPath, `${p}.transport`, `Invalid transport "${srv?.transport}"`);
        }
        if (srv && ("env" in srv || "headers" in srv)) {
          v.error(relPath, p, "Secret-leak violation: raw 'env' or 'headers' must be stripped before publishing");
        }
      });
    }
  }

  if (!doc.collisions || typeof doc.collisions !== "object") {
    v.error(relPath, "collisions", "Expected object");
  } else {
    v.assertStringArray(relPath, "collisions.slashCommands", doc.collisions.slashCommands);
    v.assertStringArray(relPath, "collisions.mcpServerNames", doc.collisions.mcpServerNames);
    v.assertStringArray(relPath, "collisions.hookEvents", doc.collisions.hookEvents);
    if (doc.collisions.agentNames !== undefined) {
      v.assertStringArray(relPath, "collisions.agentNames", doc.collisions.agentNames);
    }
  }

  if (!doc.credentials || typeof doc.credentials !== "object") {
    v.error(relPath, "credentials", "Expected object");
  } else {
    if (!Array.isArray(doc.credentials.envVars)) {
      v.error(relPath, "credentials.envVars", "Expected array");
    } else {
      doc.credentials.envVars.forEach((env, i) => {
        v.assertString(relPath, `credentials.envVars[${i}].name`, env?.name);
        if (typeof env?.required !== "boolean") v.error(relPath, `credentials.envVars[${i}].required`, "Expected boolean");
      });
    }
    v.assertStringArray(relPath, "credentials.oauthProviders", doc.credentials.oauthProviders);
  }

  v.assertString(relPath, "readmeMarkdown", doc.readmeMarkdown, { allowEmpty: true });
  v.assertString(relPath, "latestReleaseNotes", doc.latestReleaseNotes, { allowEmpty: true });

  if (!doc.securityReport || typeof doc.securityReport !== "object") {
    v.error(relPath, "securityReport", "Expected object");
  } else {
    if (doc.securityReport.riskTier !== indexEntry.security?.riskTier) {
      v.error(relPath, "securityReport.riskTier", "Mismatch with index-v2.json security.riskTier");
    }
    if (indexEntry.security?.findingCounts && doc.securityReport.findingCounts) {
      for (const sev of VALID_SEVERITIES) {
        if (indexEntry.security.findingCounts[sev] !== doc.securityReport.findingCounts[sev]) {
          v.error(
            relPath,
            `securityReport.findingCounts.${sev}`,
            "Mismatch with index-v2.json security.findingCounts"
          );
        }
      }
    }
    const fullCaps = new Set(doc.securityReport.capabilities || []);
    for (const cap of indexEntry.security?.capabilities || []) {
      if (!fullCaps.has(cap)) {
        v.error(relPath, "securityReport.capabilities", `Index capability "${cap}" missing from detail securityReport`);
      }
    }

    if (!Array.isArray(doc.securityReport.findings)) {
      v.error(relPath, "securityReport.findings", "Expected array");
    } else {
      const actualCounts = { critical: 0, high: 0, medium: 0, low: 0 };
      const blobPrefix = `https://github.com/${indexEntry.id}/blob/${doc.release?.sha}/`;

      doc.securityReport.findings.forEach((f, i) => {
        const p = `securityReport.findings[${i}]`;
        v.assertString(relPath, `${p}.id`, f?.id);
        if (!VALID_SEVERITIES.has(f?.severity)) {
          v.error(relPath, `${p}.severity`, `Invalid severity "${f?.severity}"`);
        } else {
          actualCounts[f.severity] += 1;
        }
        if (!VALID_FINDING_LAYERS.has(f?.layer)) {
          v.error(relPath, `${p}.layer`, `Invalid layer "${f?.layer}"`);
        }
        v.assertString(relPath, `${p}.capability`, f?.capability);
        v.assertString(relPath, `${p}.message`, f?.message);
        v.assertString(relPath, `${p}.file`, f?.file);
        if (!Number.isInteger(f?.line) || f.line < 1) {
          v.error(relPath, `${p}.line`, `Expected line integer greater than or equal to 1, got "${f?.line}"`);
        }
        v.assertHttpsUrl(relPath, `${p}.githubBlobUrl`, f?.githubBlobUrl, { prefix: blobPrefix });
      });

      if (!doc.securityReport.findingCounts || typeof doc.securityReport.findingCounts !== "object") {
        v.error(relPath, "securityReport.findingCounts", "Expected object");
      } else {
        for (const sev of VALID_SEVERITIES) {
          if (actualCounts[sev] !== doc.securityReport.findingCounts[sev]) {
            v.error(
              relPath,
              `securityReport.findingCounts.${sev}`,
              `Count ${doc.securityReport.findingCounts[sev]} disagrees with findings (${actualCounts[sev]})`
            );
          }
        }
      }
    }
  }

  if (!Array.isArray(doc.history) || doc.history.length === 0) {
    v.error(relPath, "history", "Expected non-empty history array");
  } else {
    if (doc.history[0]?.sha !== doc.sha) {
      v.error(relPath, "history[0].sha", "Latest history entry must match current detail SHA");
    }
    const seenHistoryShas = new Set();
    doc.history.forEach((h, i) => {
      const p = `history[${i}]`;
      if (!COMMIT_SHA_RE.test(h?.sha || "")) v.error(relPath, `${p}.sha`, "Invalid commit SHA");
      else if (seenHistoryShas.has(h.sha)) v.error(relPath, `${p}.sha`, `Duplicate SHA "${h.sha}" in history`);
      else seenHistoryShas.add(h.sha);

      if (!SEMVER_RE.test(h?.version || "")) v.error(relPath, `${p}.version`, `Invalid semver "${h?.version}"`);
      if (!VALID_RISK_TIERS.has(h?.riskTier)) v.error(relPath, `${p}.riskTier`, `Invalid riskTier "${h?.riskTier}"`);
      v.assertIsoDate(relPath, `${p}.scannedAt`, h?.scannedAt);
      v.assertStringArray(relPath, `${p}.capabilities`, h?.capabilities);
    });
  }
}

async function checkOrphanDetailFiles(v, v2Doc) {
  const expectedFiles = new Set((v2Doc?.plugins || []).map((p) => `plugins/${p.id}.json`.toLowerCase()));
  const pluginsRoot = path.join(PUBLIC_DIR, "plugins");
  const actualRelPaths = await collectAllFiles(PUBLIC_DIR, pluginsRoot);

  for (const rel of actualRelPaths) {
    if (!rel.endsWith(".json")) {
      v.error(rel, "$", "Unexpected non-JSON file inside plugins/ directory");
    } else if (!expectedFiles.has(rel.toLowerCase())) {
      v.error(rel, "$", "Orphaned plugin detail file not referenced in index-v2.json");
    }
  }
}

async function main() {
  const v = new Validator();
  const deny = await validateDenylist(v, PUBLIC_DIR);
  const { legacyBytes } = await validateLegacyIndex(v, PUBLIC_DIR, deny);
  const { v2Doc, v2Bytes } = await validateV2Index(v, PUBLIC_DIR, deny);

  if (v2Doc) {
    for (const entry of v2Doc.plugins) {
      await validatePluginDetailV2(v, entry, deny);
    }
    await checkOrphanDetailFiles(v, v2Doc);
  }

  for (const w of v.warnings) {
    if (IS_GITHUB_ACTIONS) {
      console.log(`::warning file=${w.file}::[${w.field}] ${w.message}`);
    } else {
      console.warn(`[warn] ${w.file} (${w.field}): ${w.message}`);
    }
  }

  if (v.errors.length > 0) {
    const maxToPrint = 100;
    for (const e of v.errors.slice(0, maxToPrint)) {
      if (IS_GITHUB_ACTIONS) {
        console.log(`::error file=${e.file}::[${e.field}] ${e.message}`);
      } else {
        console.error(`[error] ${e.file} (${e.field}): ${e.message}`);
      }
    }
    if (v.errors.length > maxToPrint) {
      console.error(`[error] ...and ${v.errors.length - maxToPrint} additional errors.`);
    }
    console.error(`\n[validate] FAILED with ${v.errors.length} error(s) and ${v.warnings.length} warning(s).`);
    process.exitCode = 1;
    return;
  }

  const pluginCount = v2Doc?.plugins?.length || 0;
  console.log(
    `[validate] PASSED: ${pluginCount} plugin(s), index-v2.json=${(v2Bytes / 1024).toFixed(1)} KB, ` +
      `index.json=${(legacyBytes / 1024).toFixed(1)} KB, 0 errors, ${v.warnings.length} warning(s).`
  );
}

main().catch((err) => {
  console.error("[validate] Fatal:", err);
  process.exitCode = 1;
});
