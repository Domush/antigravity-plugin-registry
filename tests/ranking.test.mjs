import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterAndSortPlugins } from "../site/catalog.js";
import {
  computeDefaultScore,
  isEverythingAntigravityPlugin,
  isOfficialPlugin,
  OFFICIAL_PLUGIN_ID,
} from "../site/ranking.js";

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

  it("penalizes high/medium findings, minified/obfuscated code, and telemetry tracking", () => {
    const nowMs = Date.parse("2026-12-27T12:00:00Z");

    const communityPlugins = computeDefaultScore(
      {
        id: OFFICIAL_PLUGIN_ID,
        iconUrl: "https://raw.githubusercontent.com/Domush/antigravity-community-marketplace/abc/icon.svg",
        stats: { stars: 6, pushedAt: "2026-12-14T01:54:17Z" },
        npm: { pkg: "antigravity-community-marketplace", weeklyDownloads: 195 },
        surface: { hasSidebarUi: true },
        security: {
          riskTier: "elevated",
          capabilities: ["fs_write_workspace", "mcp_local_exec", "network_outbound"],
          findingCounts: { critical: 0, high: 0, medium: 39, low: 0 },
        },
      },
      { nowMs }
    );
    const agyMarket = computeDefaultScore(
      {
        id: "Yawanaika/agy-market",
        stats: { stars: 5, pushedAt: "2026-12-26T09:58:57Z" },
        npm: { pkg: "agy-market", weeklyDownloads: 143 },
        surface: { hasSidebarUi: true },
        security: {
          riskTier: "elevated",
          capabilities: ["accesses_gemini_dir", "fs_write_workspace", "mcp_local_exec", "network_outbound", "process_spawn"],
          findingCounts: { critical: 0, high: 7, medium: 34, low: 10 },
        },
      },
      { nowMs }
    );
    assert.ok(
      communityPlugins > agyMarket,
      `Expected cleaner higher-star plugin (${communityPlugins}) to outrank plugin with 7 high findings (${agyMarket})`
    );

    const cleanBase = {
      stats: { stars: 50, pushedAt: "2026-12-20T00:00:00Z" },
      surface: { hasSidebarUi: false },
      security: {
        riskTier: "elevated",
        capabilities: ["mcp_local_exec"],
        findingCounts: { critical: 0, high: 0, medium: 1, low: 0 },
      },
    };
    const cleanScore = computeDefaultScore(cleanBase, { nowMs });
    const minifiedScore = computeDefaultScore(
      { ...cleanBase, security: { ...cleanBase.security, capabilities: ["mcp_local_exec", "contains_minified"] } },
      { nowMs }
    );
    const trackingScore = computeDefaultScore(
      { ...cleanBase, security: { ...cleanBase.security, capabilities: ["mcp_local_exec", "telemetry_tracking"] } },
      { nowMs }
    );
    assert.ok(minifiedScore < cleanScore, `Expected minified (${minifiedScore}) < clean (${cleanScore})`);
    assert.ok(trackingScore < minifiedScore, `Expected tracking (${trackingScore}) < minified (${minifiedScore})`);
  });

  it("applies exact M1_exp_s45 finding scaling, capability weights, combined cap, and missing-counts penalty", () => {
    const nowMs = Date.parse("2026-12-27T12:00:00Z");
    const base = {
      id: "acme/score-test",
      stats: { stars: 50, pushedAt: "2026-12-20T00:00:00Z" },
      surface: { hasSidebarUi: false },
      security: {
        riskTier: "elevated",
        capabilities: [],
        findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
      },
    };
    const daysSince = (nowMs - Date.parse("2026-12-20T00:00:00Z")) / 86_400_000;
    const baseQuality =
      12 +
      Math.min(32, (Math.log10(51) / Math.log10(5001)) * 32) +
      30 * Math.exp(-daysSince / 120);
    const expectedM1 = (bq, tierMult, penalty) =>
      Math.round(Math.max(0, Math.min(100, bq * tierMult * Math.exp(-penalty / 45))) * 100) / 100;

    const zeroScore = computeDefaultScore(base, { nowMs });
    assert.equal(zeroScore, expectedM1(baseQuality, 0.9, 0));

    // Missing / null / array / primitive findingCounts applies conservative penalty 8.
    const missingCountsScore = computeDefaultScore(
      { ...base, security: { riskTier: "elevated", capabilities: [] } },
      { nowMs }
    );
    const nullCountsScore = computeDefaultScore(
      { ...base, security: { riskTier: "elevated", capabilities: [], findingCounts: null } },
      { nowMs }
    );
    const arrayCountsScore = computeDefaultScore(
      { ...base, security: { riskTier: "elevated", capabilities: [], findingCounts: [] } },
      { nowMs }
    );
    const primitiveCountsScore = computeDefaultScore(
      { ...base, security: { riskTier: "elevated", capabilities: [], findingCounts: "bad" } },
      { nowMs }
    );
    const expectedMiss8 = expectedM1(baseQuality, 0.9, 8);
    assert.equal(missingCountsScore, expectedMiss8);
    assert.equal(nullCountsScore, expectedMiss8);
    assert.equal(arrayCountsScore, expectedMiss8);
    assert.equal(primitiveCountsScore, expectedMiss8);

    // Mid-range log scaling: log2(1+1)*3 + log2(1+3)*1 + log2(1+15)*0.25 = 3 + 2 + 1 = 6.
    const midLogScore = computeDefaultScore(
      {
        ...base,
        security: {
          ...base.security,
          findingCounts: { critical: 0, high: 1, medium: 3, low: 15 },
        },
      },
      { nowMs }
    );
    assert.equal(midLogScore, expectedM1(baseQuality, 0.9, 6));

    // Finding penalty saturates at MAX_FINDING_PENALTY (24).
    const cappedFindingScore = computeDefaultScore(
      {
        ...base,
        security: {
          ...base.security,
          findingCounts: { critical: 5, high: 100, medium: 100, low: 100 },
        },
      },
      { nowMs }
    );
    assert.equal(cappedFindingScore, expectedM1(baseQuality, 0.9, 24));

    // Exact CAPABILITY_PENALTIES weights for all 6 penalized capabilities.
    const expectedCapWeights = {
      prompt_injection_suspect: 15,
      telemetry_tracking: 12,
      unpinned_remote_runtime: 6,
      contains_minified: 4,
      credential_access: 4,
      dynamic_code_exec: 4,
    };
    for (const [cap, weight] of Object.entries(expectedCapWeights)) {
      const capScore = computeDefaultScore(
        { ...base, security: { ...base.security, capabilities: [cap] } },
        { nowMs }
      );
      assert.equal(
        capScore,
        expectedM1(baseQuality, 0.9, weight),
        `Expected ${cap} penalty weight ${weight}`
      );
    }

    // Combined security penalty (findingPenalty + capPenalty) saturates at MAX_COMBINED_SECURITY_PENALTY (38).
    // Here findingPenalty = 24 and sum(capWeights) = 45 -> total 69, capped at 38.
    const allPenaltiesScore = computeDefaultScore(
      {
        ...base,
        security: {
          riskTier: "elevated",
          capabilities: Object.keys(expectedCapWeights),
          findingCounts: { critical: 3, high: 50, medium: 50, low: 50 },
        },
      },
      { nowMs }
    );
    assert.equal(allPenaltiesScore, expectedM1(baseQuality, 0.9, 38));

    // Negative / NaN / Infinity counts are guarded safely to 0 via toNonNegCount.
    const badCountsScore = computeDefaultScore(
      {
        ...base,
        stats: { stars: -10, pushedAt: "2026-12-20T00:00:00Z" },
        npm: { pkg: "acme-pkg", weeklyDownloads: Number.NaN },
        security: {
          riskTier: "elevated",
          capabilities: [],
          findingCounts: { critical: -2, high: Number.NaN, medium: Number.POSITIVE_INFINITY, low: -5 },
        },
      },
      { nowMs }
    );
    const cleanZeroCountsScore = computeDefaultScore(
      {
        ...base,
        stats: { stars: 0, pushedAt: "2026-12-20T00:00:00Z" },
        npm: { pkg: "acme-pkg", weeklyDownloads: 0 },
        security: {
          riskTier: "elevated",
          capabilities: [],
          findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
        },
      },
      { nowMs }
    );
    assert.equal(badCountsScore, cleanZeroCountsScore);

    const nonNumberCountsScore = computeDefaultScore(
      {
        ...base,
        stats: { stars: true, pushedAt: "2026-12-20T00:00:00Z" },
        npm: { pkg: "acme-pkg", weeklyDownloads: true },
        security: {
          riskTier: "elevated",
          capabilities: [],
          findingCounts: { critical: [5], high: 0, medium: 0, low: 0 },
        },
      },
      { nowMs }
    );
    assert.equal(nonNumberCountsScore, cleanZeroCountsScore);
  });

  it("awards releaseBonus (+2) consistently for hasRelease and tagged release.ref", () => {
    const nowMs = Date.parse("2026-12-27T12:00:00Z");
    const base = {
      id: "acme/release-test",
      stats: { stars: 25, pushedAt: "2026-12-20T00:00:00Z" },
      surface: { hasSidebarUi: false },
      security: {
        riskTier: "elevated",
        capabilities: [],
        findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
      },
    };
    const noReleaseScore = computeDefaultScore(base, { nowMs });
    const hasReleaseTrue = computeDefaultScore({ ...base, hasRelease: true }, { nowMs });
    const taggedRef = computeDefaultScore({ ...base, release: { ref: "v1.2.3" } }, { nowMs });
    const hasReleaseFalse = computeDefaultScore({ ...base, hasRelease: false }, { nowMs });
    const hasReleaseFalseWithTag = computeDefaultScore(
      { ...base, hasRelease: false, release: { ref: "v1.0.0" } },
      { nowMs }
    );
    const nonStringRef = computeDefaultScore({ ...base, release: { ref: 123 } }, { nowMs });
    const mainRef = computeDefaultScore({ ...base, release: { ref: "main" } }, { nowMs });
    const masterRef = computeDefaultScore({ ...base, release: { ref: "master" } }, { nowMs });
    const paddedMainRef = computeDefaultScore({ ...base, release: { ref: " main " } }, { nowMs });

    const daysSince = (nowMs - Date.parse("2026-12-20T00:00:00Z")) / 86_400_000;
    const baseQuality =
      12 +
      Math.min(32, (Math.log10(26) / Math.log10(5001)) * 32) +
      30 * Math.exp(-daysSince / 120);
    const expectedWithRelease = Math.round(((baseQuality + 2) * 0.9) * 100) / 100;
    assert.equal(hasReleaseTrue, expectedWithRelease);
    assert.equal(taggedRef, expectedWithRelease);
    assert.equal(hasReleaseFalse, noReleaseScore);
    assert.equal(hasReleaseFalseWithTag, noReleaseScore);
    assert.equal(nonStringRef, noReleaseScore);
    assert.equal(mainRef, noReleaseScore);
    assert.equal(masterRef, noReleaseScore);
    assert.equal(paddedMainRef, noReleaseScore);
  });

  it("pins the official Community Plugins entry first only in Recommended sort with no Domush score bonus", () => {
    assert.equal(isOfficialPlugin({ id: OFFICIAL_PLUGIN_ID.toLowerCase() }), true);
    assert.equal(isOfficialPlugin({ id: "other/plugin" }), false);
    assert.equal(isEverythingAntigravityPlugin({ id: "domush/sample-tool" }), true);
    assert.equal(isEverythingAntigravityPlugin({ id: "other/sample", author: { login: "Domush" } }), true);
    assert.equal(isEverythingAntigravityPlugin({ id: "other/sample", author: { login: "other" } }), false);

    const nowMs = Date.parse("2026-12-27T12:00:00Z");
    const basePlugin = {
      stats: { stars: 10, pushedAt: "2026-12-20T00:00:00Z" },
      surface: { hasSidebarUi: false },
      security: { riskTier: "low", capabilities: [], findingCounts: { critical: 0, high: 0, medium: 0, low: 0 } },
    };
    const otherScore = computeDefaultScore({ ...basePlugin, id: "other/plugin" }, { nowMs });
    const domushScore = computeDefaultScore({ ...basePlugin, id: "Domush/sample-plugin" }, { nowMs });
    assert.equal(domushScore, otherScore);

    const plugins = [
      {
        id: "popular/low-risk",
        name: "Alpha Best",
        summary: "Highest organic score",
        author: { login: "popular" },
        version: "1.0.0",
        categories: [],
        tags: [],
        surface: { hasSidebarUi: true, components: ["skills"] },
        requiresCredentials: false,
        stats: { stars: 500, pushedAt: "2026-12-26T00:00:00Z" },
        npm: { pkg: "alpha-best", weeklyDownloads: 5000 },
        security: { riskTier: "low", capabilities: ["prompt_rules_only"], findingCounts: { critical: 0, high: 0, medium: 0, low: 0 } },
      },
      {
        id: OFFICIAL_PLUGIN_ID,
        name: "Community Plugins",
        summary: "Official client",
        author: { login: "Domush" },
        version: "1.1.3",
        categories: [],
        tags: [],
        surface: { hasSidebarUi: true, components: ["mcp_stdio"] },
        requiresCredentials: false,
        stats: { stars: 6, pushedAt: "2026-12-14T00:00:00Z" },
        security: { riskTier: "elevated", capabilities: ["mcp_local_exec"], findingCounts: { critical: 0, high: 0, medium: 5, low: 0 } },
      },
    ];

    const baseState = {
      index: { plugins },
      q: "",
      cat: "all",
      surface: "all",
      risk: "all",
      noCreds: false,
      npmOnly: false,
      bookmarksOnly: false,
      bookmarks: new Set(),
    };

    const recommended = filterAndSortPlugins({ ...baseState, sort: "default" });
    assert.deepEqual(recommended.map((p) => p.id), [OFFICIAL_PLUGIN_ID, "popular/low-risk"]);

    const byStars = filterAndSortPlugins({ ...baseState, sort: "stars" });
    assert.deepEqual(byStars.map((p) => p.id), ["popular/low-risk", OFFICIAL_PLUGIN_ID]);
  });
});
