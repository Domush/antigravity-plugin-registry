import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { buildDetailDoc, runWithConcurrency } from "../scripts/lib/index-builders.mjs";
import {
  doesNpmMetadataMatchRepo,
  extractGitHubRepoIdFromUrl,
  fetchCandidateNpmPackageNameFromGitHub,
  fetchNpmPackageStats,
  isValidNpmPackageName,
  readCandidateNpmPackageName,
  refreshNpmDownloadsIfStale,
  resolveNpmStatsForCacheHit,
} from "../scripts/lib/npm-client.mjs";
import { filterAndSortPlugins } from "../site/catalog.js";
import { computeDefaultScore } from "../site/ranking.js";

describe("scripts/lib/npm-client.mjs — npm detection, ownership verification, and downloads", () => {
  it("validates npm package names and extracts GitHub owner/repo from repository URLs", () => {
    assert.equal(isValidNpmPackageName("antigravity-community-marketplace"), true);
    assert.equal(isValidNpmPackageName("@domush/sample-plugin"), true);
    assert.equal(isValidNpmPackageName("../bad"), false);
    assert.equal(isValidNpmPackageName("UPPERCASE"), false);

    assert.equal(
      extractGitHubRepoIdFromUrl("git+https://github.com/Domush/antigravity-community-marketplace.git"),
      "domush/antigravity-community-marketplace"
    );
    assert.equal(
      extractGitHubRepoIdFromUrl("git@github.com:Acme/Sample-Repo.git"),
      "acme/sample-repo"
    );
    assert.equal(extractGitHubRepoIdFromUrl("https://gitlab.com/acme/repo"), null);

    assert.equal(
      doesNpmMetadataMatchRepo(
        { repository: { url: "git+https://github.com/Domush/Test-Plugin.git" } },
        "domush/test-plugin"
      ),
      true
    );
    assert.equal(
      doesNpmMetadataMatchRepo(
        { repository: { url: "https://github.com/other/unrelated.git" } },
        "domush/test-plugin"
      ),
      false
    );
  });

  it("readCandidateNpmPackageName skips private packages and reads public package names", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "agy-npm-test-"));
    try {
      assert.equal(await readCandidateNpmPackageName(tmp), null);

      await fs.writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "priv-pkg", private: true }));
      assert.equal(await readCandidateNpmPackageName(tmp), null);

      await fs.writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "@acme/my-plugin" }));
      assert.equal(await readCandidateNpmPackageName(tmp), "@acme/my-plugin");
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it("fetchNpmPackageStats verifies repo match, fetches weekly downloads, and refreshes stale counts", async () => {
    const mockFetch = async (url) => {
      if (url.startsWith("https://registry.npmjs.org/")) {
        return {
          ok: true,
          status: 200,
          async json() {
            return { repository: { url: "git+https://github.com/acme/my-plugin.git" } };
          },
        };
      }
      if (url.startsWith("https://api.npmjs.org/downloads/point/last-week/")) {
        return {
          ok: true,
          status: 200,
          async json() {
            return { downloads: 1234 };
          },
        };
      }
      return { ok: false, status: 404 };
    };

    const stats = await fetchNpmPackageStats({
      packageName: "my-plugin",
      repoFullName: "acme/my-plugin",
      fetchImpl: mockFetch,
      nowIso: "2026-12-10T00:00:00.000Z",
    });
    assert.deepEqual(stats, {
      pkg: "my-plugin",
      weeklyDownloads: 1234,
      fetchedAt: "2026-12-10T00:00:00.000Z",
    });

    const mismatched = await fetchNpmPackageStats({
      packageName: "my-plugin",
      repoFullName: "someone-else/other-repo",
      fetchImpl: mockFetch,
    });
    assert.equal(mismatched, null);

    // Fresh entry is returned unchanged; stale entry refreshes downloads
    const fresh = await refreshNpmDownloadsIfStale({
      prevNpm: stats,
      fetchImpl: mockFetch,
      nowMs: Date.parse("2026-12-10T06:00:00.000Z"),
    });
    assert.equal(fresh, stats);

    const stale = await refreshNpmDownloadsIfStale({
      prevNpm: stats,
      fetchImpl: async () => ({ ok: true, status: 200, async json() { return { downloads: 2500 }; } }),
      nowMs: Date.parse("2026-12-12T06:00:00.000Z"),
    });
    assert.equal(stale.weeklyDownloads, 2500);
  });

  it("backfills npm stats on cache hits via raw package.json and limits concurrency cleanly", async () => {
    const rawPkg = await fetchCandidateNpmPackageNameFromGitHub({
      repoFullName: "acme/my-plugin",
      sha: "a".repeat(40),
      fetchImpl: async (url) => {
        assert.match(url, /raw\.githubusercontent\.com\/acme\/my-plugin\/a{40}\/package\.json/);
        return { ok: true, status: 200, async json() { return { name: "my-plugin" }; } };
      },
    });
    assert.equal(rawPkg, "my-plugin");

    const backfillRes = await resolveNpmStatsForCacheHit({
      prevDetail: { id: "acme/my-plugin" },
      repoFullName: "acme/my-plugin",
      sha: "a".repeat(40),
      nowMs: Date.parse("2026-12-10T12:00:00.000Z"),
      fetchImpl: async (url) => {
        if (url.includes("raw.githubusercontent.com")) {
          return { ok: true, status: 200, async json() { return { name: "my-plugin" }; } };
        }
        if (url.startsWith("https://registry.npmjs.org/")) {
          return { ok: true, status: 200, async json() { return { repository: { url: "https://github.com/acme/my-plugin" } }; } };
        }
        return { ok: true, status: 200, async json() { return { downloads: 777 }; } };
      },
    });
    assert.equal(backfillRes.npm.pkg, "my-plugin");
    assert.equal(backfillRes.npm.weeklyDownloads, 777);
    assert.equal(backfillRes.npmCheckedAt, "2026-12-10T12:00:00.000Z");

    // Once npmCheckedAt is recorded with no npm package, subsequent cache hits do zero HTTP fetches
    const skippedRes = await resolveNpmStatsForCacheHit({
      prevDetail: { id: "acme/no-npm", npmCheckedAt: "2026-12-10T10:00:00.000Z" },
      repoFullName: "acme/no-npm",
      sha: "b".repeat(40),
      fetchImpl: async () => {
        throw new Error("Should not fetch when npmCheckedAt is already recorded");
      },
    });
    assert.equal(skippedRes.npm, null);

    let active = 0;
    let maxActive = 0;
    const seen = [];
    await runWithConcurrency([1, 2, 3, 4, 5, 6], 3, async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 10));
      seen.push(item);
      active -= 1;
    });
    assert.ok(maxActive <= 3 && maxActive >= 2);
    assert.deepEqual(seen.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
    assert.equal(typeof buildDetailDoc, "function");
  });
});

describe("site/ranking.js & site/catalog.js — weighted default ranking and npmOnly filtering", () => {
  it("rewards active, npm-backed, low-risk plugins over stale high-star-only plugins", () => {
    const nowMs = Date.parse("2026-12-10T12:00:00Z");

    const stalePopular = computeDefaultScore(
      {
        stats: { stars: 5000, pushedAt: "2025-01-01T00:00:00Z" },
        security: { riskTier: "elevated" },
        surface: { hasSidebarUi: false },
      },
      { nowMs }
    );
    const activeNpmLowRisk = computeDefaultScore(
      {
        iconUrl: "https://raw.githubusercontent.com/acme/fresh/abc/icon.svg",
        stats: { stars: 60, pushedAt: "2026-12-09T12:00:00Z" },
        npm: { pkg: "@acme/fresh", weeklyDownloads: 1500 },
        security: { riskTier: "low" },
        surface: { hasSidebarUi: true },
        release: { ref: "v1.2.0" },
      },
      { nowMs }
    );

    assert.ok(
      activeNpmLowRisk > stalePopular,
      `Expected active npm plugin (${activeNpmLowRisk}) to outrank stale popular (${stalePopular})`
    );
  });

  it("filterAndSortPlugins supports default sort and npmOnly filtering", () => {
    const plugins = [
      {
        id: "acme/stale-stars",
        name: "Stale Stars",
        summary: "Old repo",
        author: { login: "acme" },
        version: "1.0.0",
        categories: [],
        tags: [],
        surface: { hasSidebarUi: false, components: ["skills"] },
        requiresCredentials: false,
        stats: { stars: 500, pushedAt: "2025-01-01T00:00:00Z" },
        score: 42.5,
        security: { riskTier: "low", capabilities: [] },
      },
      {
        id: "acme/fresh-npm",
        name: "Fresh NPM",
        summary: "Active npm package",
        author: { login: "acme" },
        version: "2.0.0",
        categories: [],
        tags: [],
        surface: { hasSidebarUi: true, components: ["mcp_stdio"] },
        requiresCredentials: false,
        stats: { stars: 35, pushedAt: "2026-12-09T00:00:00Z" },
        npm: { pkg: "fresh-npm", weeklyDownloads: 900 },
        score: 78.2,
        security: { riskTier: "low", capabilities: [] },
      },
    ];

    const defaultSorted = filterAndSortPlugins({
      index: { plugins },
      q: "",
      cat: "all",
      surface: "all",
      risk: "all",
      sort: "default",
      noCreds: false,
      npmOnly: false,
      bookmarksOnly: false,
      bookmarks: new Set(),
    });
    assert.deepEqual(defaultSorted.map((p) => p.id), ["acme/fresh-npm", "acme/stale-stars"]);

    const npmFiltered = filterAndSortPlugins({
      index: { plugins },
      q: "",
      cat: "all",
      surface: "all",
      risk: "all",
      sort: "default",
      noCreds: false,
      npmOnly: true,
      bookmarksOnly: false,
      bookmarks: new Set(),
    });
    assert.deepEqual(npmFiltered.map((p) => p.id), ["acme/fresh-npm"]);

    const authorFiltered = filterAndSortPlugins({
      index: {
        plugins: [
          ...plugins,
          {
            id: "other/tool",
            name: "Other Tool",
            summary: "Different author",
            author: { login: "other" },
            version: "1.0.0",
            categories: [],
            tags: [],
            surface: { hasSidebarUi: false, components: ["skills"] },
            requiresCredentials: false,
            stats: { stars: 100, pushedAt: "2026-12-09T00:00:00Z" },
            score: 90,
            security: { riskTier: "low", capabilities: [] },
          },
        ],
      },
      q: "",
      author: "ACME",
      cat: "all",
      surface: "all",
      risk: "all",
      sort: "default",
      noCreds: false,
      npmOnly: false,
      bookmarksOnly: false,
      bookmarks: new Set(),
    });
    assert.deepEqual(authorFiltered.map((p) => p.id), ["acme/fresh-npm", "acme/stale-stars"]);
  });
});
