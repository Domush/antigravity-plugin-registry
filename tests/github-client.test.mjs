import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createGitHubClient,
  DEFAULT_DISCOVERY_TOPICS,
} from "../scripts/lib/github-client.mjs";

function makeJsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("scripts/lib/github-client.mjs — multi-topic discovery & release resolution", () => {
  it("searches both agy-plugin and antigravity-plugin topics by default and deduplicates repos", async () => {
    const requestedUrls = [];
    const mockFetch = async (url) => {
      requestedUrls.push(String(url));
      const parsedUrl = new URL(url);
      const q = parsedUrl.searchParams.get("q") || "";
      if (q.includes("topic:agy-plugin")) {
        return makeJsonResponse({
          total_count: 2,
          items: [
            { full_name: "alice/plugin-one", pushed_at: "2026-11-20T00:00:00Z" },
            { full_name: "bob/shared-plugin", pushed_at: "2026-11-21T00:00:00Z" },
          ],
        });
      }
      if (q.includes("topic:antigravity-plugin")) {
        return makeJsonResponse({
          total_count: 2,
          items: [
            { full_name: "Bob/shared-plugin", pushed_at: "2026-11-21T00:00:00Z" },
            { full_name: "carol/plugin-two", pushed_at: "2026-11-22T00:00:00Z" },
          ],
        });
      }
      throw new Error(`Unexpected query: ${url}`);
    };

    assert.deepEqual(DEFAULT_DISCOVERY_TOPICS, ["agy-plugin", "antigravity-plugin"]);

    const client = createGitHubClient({
      userAgent: "agy-plugin-registry-test/1.0.0",
      fetchImpl: mockFetch,
      searchDelayMs: 0,
    });

    const repos = await client.discoverRepositories();
    assert.equal(requestedUrls.length, 2);
    assert.equal(repos.length, 3);
    assert.deepEqual(
      repos.map((r) => r.full_name),
      ["alice/plugin-one", "Bob/shared-plugin", "carol/plugin-two"]
    );
  });

  it("rejects empty or invalid topics configuration fail-fast", () => {
    assert.throws(
      () => createGitHubClient({ userAgent: "test/1.0", topics: [] }),
      /at least one non-empty discovery topic/i
    );
    assert.throws(
      () => createGitHubClient({ userAgent: "test/1.0", topics: "agy-plugin" }),
      /topics to be an array/i
    );
  });

  it("preserves release-first resolution with default-branch fallback when no release exists", async () => {
    const releaseSha = "1".repeat(40);
    const headSha = "2".repeat(40);

    const client = createGitHubClient({
      userAgent: "agy-plugin-registry-test/1.0.0",
      searchDelayMs: 0,
      fetchImpl: async (url) => {
        const pathname = new URL(url).pathname;
        if (pathname === "/repos/dev/with-release/releases/latest") {
          return makeJsonResponse({
            tag_name: "v1.2.0",
            draft: false,
            prerelease: false,
            published_at: "2026-11-10T00:00:00Z",
            body: "Release notes",
          });
        }
        if (pathname === "/repos/dev/with-release/commits/v1.2.0") {
          return makeJsonResponse({ sha: releaseSha, commit: { committer: { date: "2026-11-10T00:00:00Z" } } });
        }
        if (pathname === "/repos/dev/no-release/releases/latest") {
          return makeJsonResponse({ message: "Not Found" }, 404);
        }
        if (pathname === "/repos/dev/no-release/commits/main") {
          return makeJsonResponse({ sha: headSha, commit: { committer: { date: "2026-11-25T00:00:00Z" } } });
        }
        throw new Error(`Unexpected request: ${pathname}`);
      },
    });

    const releasedTarget = await client.resolveTargetRelease({
      full_name: "dev/with-release",
      default_branch: "main",
      pushed_at: "2026-11-26T00:00:00Z",
    });
    assert.equal(releasedTarget.ref, "v1.2.0");
    assert.equal(releasedTarget.sha, releaseSha);
    assert.equal(releasedTarget.releaseNotes, "Release notes");

    const headTarget = await client.resolveTargetRelease({
      full_name: "dev/no-release",
      default_branch: "main",
      pushed_at: "2026-11-26T00:00:00Z",
    });
    assert.equal(headTarget.ref, "main");
    assert.equal(headTarget.sha, headSha);
    assert.equal(headTarget.releaseNotes, "");
  });

  it("resolveTargetReleasesBatch resolves releases and default branches via GraphQL and skips drafts/missing", async () => {
    const relSha = "c".repeat(40);
    const branchSha = "d".repeat(64);
    let graphqlCalls = 0;

    const client = createGitHubClient({
      githubToken: "test-token",
      userAgent: "test-agent/1.0.0",
      searchDelayMs: 0,
      fetchImpl: async (url, opts) => {
        assert.equal(url, "https://api.github.com/graphql");
        assert.equal(opts.method, "POST");
        graphqlCalls += 1;
        return makeJsonResponse({
          data: {
            r0: {
              latestRelease: {
                tagName: "v2.0.0",
                isDraft: false,
                isPrerelease: false,
                publishedAt: "2026-12-01T00:00:00Z",
                description: "Stable release",
                tagCommit: { oid: relSha, committedDate: "2026-12-01T00:00:00Z" },
              },
              defaultBranchRef: {
                name: "main",
                target: { oid: "e".repeat(40), committedDate: "2026-11-30T00:00:00Z" },
              },
            },
            r1: {
              latestRelease: {
                tagName: "v3.0.0-rc1",
                isDraft: false,
                isPrerelease: true,
                publishedAt: "2026-12-02T00:00:00Z",
                description: "Pre-release",
                tagCommit: { oid: "f".repeat(40), committedDate: "2026-12-02T00:00:00Z" },
              },
              defaultBranchRef: {
                name: "develop",
                target: { oid: branchSha, committedDate: "2026-12-03T00:00:00Z" },
              },
            },
            r2: null,
          },
        });
      },
    });

    const batch = await client.resolveTargetReleasesBatch([
      { full_name: "acme/released", default_branch: "main", pushed_at: "2026-12-01T00:00:00Z" },
      { full_name: "acme/prerelease-only", default_branch: "develop", pushed_at: "2026-12-03T00:00:00Z" },
      { full_name: "acme/missing", default_branch: "main", pushed_at: "2026-12-03T00:00:00Z" },
    ]);

    assert.equal(graphqlCalls, 1);
    assert.deepEqual(batch.get("acme/released"), {
      ref: "v2.0.0",
      sha: relSha,
      publishedAt: "2026-12-01T00:00:00Z",
      releaseNotes: "Stable release",
    });
    assert.deepEqual(batch.get("acme/prerelease-only"), {
      ref: "develop",
      sha: branchSha,
      publishedAt: "2026-12-03T00:00:00Z",
      releaseNotes: "",
    });
    assert.equal(batch.has("acme/missing"), false);
  });

  it("retries timed-out GitHub API calls up to the retry budget instead of hanging", async () => {
    let attempts = 0;
    const client = createGitHubClient({
      userAgent: "agy-plugin-registry-test/1.0.0",
      requestTimeoutMs: 25,
      fetchImpl: async (_url, init) => {
        attempts += 1;
        assert.ok(init.signal);
        if (attempts === 1) {
          const err = new Error("Request timed out");
          err.name = "TimeoutError";
          throw err;
        }
        return makeJsonResponse({ full_name: "alice/recovered", default_branch: "main" });
      },
    });

    const repo = await client.discoverRepositories("alice/recovered");
    assert.equal(attempts, 2);
    assert.equal(repo[0].full_name, "alice/recovered");
  });
});
