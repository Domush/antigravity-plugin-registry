import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  computeContentTreeSha256,
  runSecurityScan,
  validateAndParsePlugin,
} from "../scripts/crawl.mjs";
import {
  buildDetailDoc,
  buildLegacyUpdateStubEntry,
  buildV2IndexEntry,
  selectIndexCapabilities,
} from "../scripts/lib/index-builders.mjs";
import { computeDefaultScore } from "../site/ranking.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VALIDATE_SCRIPT = path.resolve(__dirname, "../scripts/validate-output.mjs");

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "agy-validate-test-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function writeFixtureFiles(rootDir, fileMap) {
  const files = [];
  for (const [relPath, content] of Object.entries(fileMap)) {
    const abs = path.join(rootDir, ...relPath.split("/"));
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const body = typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n";
    await fs.writeFile(abs, body, "utf8");
    files.push(relPath);
  }
  return files.sort();
}

function makeMockRepo(id) {
  const [owner] = id.split("/");
  return {
    full_name: id,
    description: `Mock repository for ${id}`,
    html_url: `https://github.com/${id}`,
    default_branch: "main",
    stargazers_count: 42,
    forks_count: 5,
    open_issues_count: 1,
    pushed_at: "2026-11-20T12:00:00Z",
    license: { spdx_id: "MIT" },
    topics: ["agy-plugin", "agy-cat-gamedev", "unity"],
    owner: {
      login: owner,
      avatar_url: `https://avatars.githubusercontent.com/u/1001?v=4`,
      html_url: `https://github.com/${owner}`,
    },
  };
}

async function runValidateOutput(publicDir) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [VALIDATE_SCRIPT, publicDir], {
      env: { ...process.env, GITHUB_ACTIONS: "false" },
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return {
      code: typeof err.code === "number" ? err.code : 1,
      stdout: err.stdout || "",
      stderr: err.stderr || "",
    };
  }
}

describe("scripts/validate-output.mjs — end-to-end v1 stub + v2 catalog pass and fail gates", () => {
  async function buildValidPublicRegistry(publicDir) {
    const fixtureRepoDir = path.join(publicDir, "..", "mock-plugin-src");
    await fs.mkdir(fixtureRepoDir, { recursive: true });
    const files = await writeFixtureFiles(fixtureRepoDir, {
      "plugin.json": {
        name: "unity-helper",
        displayName: "Unity Helper",
        version: "1.4.0",
        description: "UITK layout assistant.",
      },
      "skills/uitk-check/SKILL.md": "---\nname: uitk-check\n---\nCheck UXML.",
      "README.md": "# Unity Helper\nReady to use.",
    });

    const repo = makeMockRepo("acme-dev/agy-unity-helper");
    const sha = "1234567890abcdef1234567890abcdef12345678";
    const { contentTreeSha256 } = await computeContentTreeSha256(fixtureRepoDir);
    const parsed = await validateAndParsePlugin(fixtureRepoDir, files, repo);
    const security = await runSecurityScan({
      sandboxDir: fixtureRepoDir,
      files,
      parsed,
      repoFullName: repo.full_name,
      sha,
      skipSemgrep: true,
    });

    const detailRelPath = `plugins/${repo.full_name}.json`;
    const now = "2026-11-26T23:00:00Z";

    const denylist = {
      schemaVersion: 1,
      updatedAt: now,
      blockedRepos: [
        {
          id: "bad-actor/malware-plugin",
          reason: "Exfiltrates credentials.",
          severity: "critical",
          blockedAt: now,
        },
      ],
      blockedShas: [],
    };

    const marketplaceClient = {
      latestVersion: "1.1.0",
      minSupportedVersion: "1.1.0",
      releaseUrl: "https://github.com/Domush/antigravity-community-marketplace/releases/latest",
    };

    const detailDoc = buildDetailDoc({
      schemaVersion: 2,
      id: repo.full_name,
      name: parsed.displayName,
      pluginName: parsed.pluginName,
      summary: parsed.manifest.description,
      author: {
        login: repo.owner.login,
        avatarUrl: repo.owner.avatar_url,
        url: repo.owner.html_url,
      },
      repoUrl: repo.html_url,
      license: "MIT",
      version: parsed.manifest.version,
      minAppVersion: null,
      release: {
        ref: "v1.4.0",
        sha,
        tarballUrl: `https://api.github.com/repos/${repo.full_name}/tarball/${sha}`,
        contentTreeSha256,
        archiveBytes: 2048,
        publishedAt: now,
      },
      surface: parsed.surface,
      categories: parsed.categories,
      tags: parsed.tags,
      requiresCredentials: false,
      stats: {
        stars: repo.stargazers_count,
        forks: repo.forks_count,
        openIssues: repo.open_issues_count,
        pushedAt: repo.pushed_at,
      },
      npm: {
        pkg: "agy-unity-helper",
        weeklyDownloads: 320,
        fetchedAt: now,
      },
      scannerVersion: security.scannerVersion,
      scannedAt: security.scannedAt,
      manifest: {
        manifestPath: parsed.manifestPath,
        name: parsed.pluginName,
        displayName: parsed.displayName,
        version: parsed.manifest.version,
        minAppVersion: null,
        mcpServers: parsed.mcpServers,
        hooks: parsed.hooks.commandHooks,
        skills: parsed.skills,
        agents: parsed.agents,
      },
      collisions: parsed.collisions,
      credentials: parsed.credentials,
      readmeMarkdown: parsed.readmeMarkdown,
      latestReleaseNotes: "Initial release.",
      securityReport: {
        riskTier: security.riskTier,
        capabilities: security.capabilities,
        findingCounts: security.findingCounts,
        findings: security.findings,
      },
      history: [
        {
          version: parsed.manifest.version,
          sha,
          scannedAt: security.scannedAt,
          riskTier: security.riskTier,
          capabilities: security.capabilities,
        },
      ],
    });

    const v2Entry = buildV2IndexEntry(detailDoc);
    const indexV2Doc = {
      schemaVersion: 2,
      generatedAt: now,
      crawlerVersion: "2.0.0",
      scannerVersion: security.scannerVersion,
      totalPlugins: 1,
      marketplaceClient,
      plugins: [v2Entry],
    };

    const legacyEntry = buildLegacyUpdateStubEntry({
      clientRepoId: "Domush/antigravity-community-marketplace",
      marketplaceClient,
      scannerVersion: security.scannerVersion,
      generatedAt: now,
    });
    const legacyIndexDoc = {
      schemaVersion: 1,
      generatedAt: now,
      crawlerVersion: "2.0.0",
      scannerVersion: security.scannerVersion,
      totalPlugins: 1,
      marketplaceClient,
      plugins: [legacyEntry],
    };

    await writeFixtureFiles(publicDir, {
      "denylist.json": denylist,
      "index.json": legacyIndexDoc,
      "index-v2.json": indexV2Doc,
      [detailRelPath]: detailDoc,
    });

    return { indexV2Doc, legacyIndexDoc, detailDoc, detailRelPath };
  }

  it("exits 0 on a valid v1 stub + v2 catalog (including optional HTTPS iconUrl)", async () => {
    await withTempDir(async (tmp) => {
      const publicDir = path.join(tmp, "public");
      const { indexV2Doc, detailDoc, detailRelPath } = await buildValidPublicRegistry(publicDir);

      const pinnedIcon = `https://raw.githubusercontent.com/${detailDoc.id}/${detailDoc.release.sha}/icon.svg`;
      indexV2Doc.plugins[0].iconUrl = pinnedIcon;
      detailDoc.iconUrl = pinnedIcon;
      await writeFixtureFiles(publicDir, {
        "index-v2.json": indexV2Doc,
        [detailRelPath]: detailDoc,
      });

      const res = await runValidateOutput(publicDir);
      assert.equal(res.code, 0, `Expected pass, got stderr:\n${res.stderr}`);
      assert.match(res.stdout, /PASSED: 1 plugin\(s\)/);
    });
  });

  it("rejects insecure, unpinned, off-origin, empty, query/fragment, traversal, and non-image iconUrl values", async () => {
    await withTempDir(async (tmp) => {
      const publicDir = path.join(tmp, "public");
      const { indexV2Doc, detailDoc } = await buildValidPublicRegistry(publicDir);
      const { id } = detailDoc;
      const { sha } = detailDoc.release;

      const badIconUrls = [
        ["http://raw.githubusercontent.com/" + `${id}/${sha}/icon.svg`, /Expected URL starting with "https:\/\/raw\.githubusercontent\.com\//],
        ["https://evil.example/pixel.png", /Expected URL starting with "https:\/\/raw\.githubusercontent\.com\//],
        [`https://raw.githubusercontent.com/${id}/main/icon.svg`, /iconUrl must pin exact repo and commit SHA/],
        [`https://raw.githubusercontent.com/${id}/${sha}/`, /iconUrl contains empty path or disallowed characters/],
        [`https://raw.githubusercontent.com/${id}/${sha}/icon.svg?t=1`, /iconUrl contains empty path or disallowed characters/],
        [`https://raw.githubusercontent.com/${id}/${sha}/icon.svg#frag`, /iconUrl contains empty path or disallowed characters/],
        [`https://raw.githubusercontent.com/${id}/${sha}/../secret.png`, /iconUrl contains invalid path segment/],
        [`https://raw.githubusercontent.com/${id}/${sha}/%2e%2e/secret.png`, /iconUrl contains unsafe decoded path segment/],
        [`https://raw.githubusercontent.com/${id}/${sha}/README.md`, /iconUrl must target a supported image/],
      ];

      for (const [badUrl, expectedErr] of badIconUrls) {
        indexV2Doc.plugins[0].iconUrl = badUrl;
        await fs.writeFile(path.join(publicDir, "index-v2.json"), JSON.stringify(indexV2Doc, null, 2));

        const res = await runValidateOutput(publicDir);
        assert.equal(res.code, 1, `Expected failure for iconUrl: ${badUrl}`);
        assert.match(res.stderr, expectedErr, `Unexpected error for iconUrl ${badUrl}:\n${res.stderr}`);
      }
    });
  });

  it("rejects legacy index.json when plugins.length !== 1 or index-v2.json exceeds hard size cap", async () => {
    await withTempDir(async (tmp) => {
      const publicDir = path.join(tmp, "public");
      const { legacyIndexDoc, indexV2Doc } = await buildValidPublicRegistry(publicDir);

      legacyIndexDoc.plugins = [];
      legacyIndexDoc.totalPlugins = 0;
      indexV2Doc.plugins[0].summary = "x".repeat(250);
      await writeFixtureFiles(publicDir, {
        "index.json": legacyIndexDoc,
        "index-v2.json": indexV2Doc,
      });

      const res = await runValidateOutput(publicDir);
      assert.equal(res.code, 1);
      assert.match(res.stderr, /Legacy index\.json must contain exactly 1 update-stub entry/);
      assert.match(res.stderr, /Summary exceeds 200 chars/);
    });
  });

  it("accepts 64-char SHA-256 Git commit SHAs alongside 40-char SHA-1 commit SHAs", async () => {
    await withTempDir(async (tmp) => {
      const publicDir = path.join(tmp, "public");
      const { indexV2Doc, detailDoc, detailRelPath } = await buildValidPublicRegistry(publicDir);

      const sha256Commit = "efb764c9fb3f6e1074d8fd351f884d0fd22c7524f25b170c10b44009bf324322";
      detailDoc.sha = sha256Commit;
      detailDoc.release.sha = sha256Commit;
      detailDoc.release.tarballUrl = `https://api.github.com/repos/${detailDoc.id}/tarball/${sha256Commit}`;
      detailDoc.history[0].sha = sha256Commit;
      await writeFixtureFiles(publicDir, {
        "index-v2.json": indexV2Doc,
        [detailRelPath]: detailDoc,
      });

      const res = await runValidateOutput(publicDir);
      assert.equal(res.code, 0, `Expected pass for SHA-256 commit, got stderr:\n${res.stderr}`);
      assert.match(res.stdout, /PASSED: 1 plugin\(s\)/);
    });
  });

  it("blocks deployment when a denylisted repo, mutable tarball URL, secret leak, parity drift, or orphan file appears", async () => {
    await withTempDir(async (tmp) => {
      const publicDir = path.join(tmp, "public");
      const { indexV2Doc, detailDoc, detailRelPath } = await buildValidPublicRegistry(publicDir);

      detailDoc.release.tarballUrl =
        "https://api.github.com/repos/acme-dev/agy-unity-helper/tarball/main";

      const denylistPath = path.join(publicDir, "denylist.json");
      const denylist = JSON.parse(await fs.readFile(denylistPath, "utf8"));
      denylist.blockedRepos.push({
        id: "acme-dev/agy-unity-helper",
        reason: "Simulated emergency revocation",
        severity: "critical",
        blockedAt: "2026-11-26T23:05:00Z",
      });
      await fs.writeFile(denylistPath, JSON.stringify(denylist, null, 2));

      detailDoc.securityReport.riskTier = "high";
      detailDoc.manifest.mcpServers.push({
        name: "leaked",
        transport: "stdio",
        env: { SECRET_KEY: "sk-live-oops" },
      });

      await writeFixtureFiles(publicDir, {
        "index-v2.json": indexV2Doc,
        [detailRelPath]: detailDoc,
        "plugins/ghost/orphan.json": { orphan: true },
      });

      const res = await runValidateOutput(publicDir);
      assert.equal(res.code, 1, "Expected validate-output.mjs to fail with exit code 1");
      assert.match(res.stderr, /Denylisted repository .* leaked into index-v2\.json/);
      assert.match(res.stderr, /Tarball URL must pin exact commit SHA/);
      assert.match(res.stderr, /Secret-leak violation/);
      assert.match(res.stderr, /Mismatch with index-v2\.json security\.riskTier/);
      assert.match(res.stderr, /Orphaned plugin detail file/);
    });
  });

  it("prioritizes critical capabilities in index-v2 entries and rejects findingCounts parity drift", async () => {
    const selected = selectIndexCapabilities([
      "accesses_gemini_dir",
      "cli_installer_fs",
      "fs_write_workspace",
      "mcp_local_exec",
      "network_outbound",
      "prompt_rules_only",
      "runs_shell_hooks",
      "unpinned_remote_runtime",
    ]);
    assert.equal(selected.length, 6);
    assert.ok(selected.includes("runs_shell_hooks"));
    assert.ok(selected.includes("unpinned_remote_runtime"));
    assert.ok(selected.includes("prompt_rules_only"));

    await withTempDir(async (tmp) => {
      const publicDir = path.join(tmp, "public");
      const { indexV2Doc, detailDoc, detailRelPath } = await buildValidPublicRegistry(publicDir);
      assert.deepEqual(indexV2Doc.plugins[0].security.findingCounts, detailDoc.securityReport.findingCounts);

      indexV2Doc.plugins[0].security.findingCounts.high = 99;
      await writeFixtureFiles(publicDir, {
        "index-v2.json": indexV2Doc,
        [detailRelPath]: detailDoc,
      });

      const res = await runValidateOutput(publicDir);
      assert.equal(res.code, 1);
      assert.match(res.stderr, /Mismatch with index-v2\.json security\.findingCounts/);
    });
  });

  it("retains all 6 penalized capabilities in priority order ahead of runs_shell_hooks and runs_local_hooks", () => {
    const selected = selectIndexCapabilities([
      "runs_shell_hooks",
      "runs_local_hooks",
      "dynamic_code_exec",
      "credential_access",
      "contains_minified",
      "unpinned_remote_runtime",
      "telemetry_tracking",
      "prompt_injection_suspect",
    ]);
    assert.deepEqual(selected, [
      "prompt_injection_suspect",
      "telemetry_tracking",
      "unpinned_remote_runtime",
      "contains_minified",
      "credential_access",
      "dynamic_code_exec",
    ]);
  });

  it("emits hasRelease boolean in buildV2IndexEntry and keeps live score parity", () => {
    const nowMs = Date.parse("2026-12-27T12:00:00Z");
    const baseDetail = {
      id: "acme/parity-plugin",
      name: "Parity Plugin",
      summary: "Tests index-v2 score parity and hasRelease.",
      author: { login: "acme" },
      version: "1.0.0",
      surface: { hasSidebarUi: true, components: ["skills"] },
      categories: ["tools"],
      tags: ["parity"],
      requiresCredentials: false,
      stats: { stars: 40, pushedAt: "2026-12-20T00:00:00Z" },
      securityReport: {
        riskTier: "elevated",
        capabilities: ["contains_minified", "telemetry_tracking"],
        findingCounts: { critical: 0, high: 1, medium: 2, low: 3 },
      },
    };

    const taggedEntry = buildV2IndexEntry(
      { ...baseDetail, release: { ref: "v1.0.0" } },
      { nowMs }
    );
    assert.equal(taggedEntry.hasRelease, true);
    assert.equal(computeDefaultScore(taggedEntry, { nowMs }), taggedEntry.score);

    for (const ref of ["main", "master", undefined]) {
      const entry = buildV2IndexEntry(
        { ...baseDetail, release: ref === undefined ? {} : { ref } },
        { nowMs }
      );
      assert.equal(entry.hasRelease, false);
      assert.equal(computeDefaultScore(entry, { nowMs }), entry.score);
    }
  });
});
