import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildV2IndexEntry, selectIndexTags } from "../scripts/lib/index-builders.mjs";
import { buildIssueOpsAuditResult } from "../scripts/lib/issue-ops-summary.mjs";

function makeSampleDetailDoc(overrides = {}) {
  return {
    schemaVersion: 2,
    id: "wassim-azi/agy-powerline",
    name: "AGY Powerline",
    pluginName: "agy-powerline",
    summary: "Statusline plugin for Antigravity.",
    author: {
      login: "wassim-azi",
      avatarUrl: "https://avatars.githubusercontent.com/u/12345?v=4",
      url: "https://github.com/wassim-azi",
    },
    repoUrl: "https://github.com/wassim-azi/agy-powerline",
    license: "MIT",
    version: "1.2.0",
    minAppVersion: "2.34.0",
    sha: "abcdef1234567890abcdef1234567890abcdef12",
    release: {
      ref: "v1.2.0",
      sha: "abcdef1234567890abcdef1234567890abcdef12",
      tarballUrl: "https://api.github.com/repos/wassim-azi/agy-powerline/tarball/abcdef1234567890abcdef1234567890abcdef12",
      contentTreeSha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      archiveBytes: 2048,
      publishedAt: "2026-12-14T10:00:00Z",
    },
    surface: {
      hasSidebarUi: true,
      uiSlots: ["sidebar", "statusBar"],
      components: ["StatusPanel"],
    },
    categories: ["developer-tools"],
    tags: ["powerline"],
    requiresCredentials: false,
    stats: {
      stars: 12,
      forks: 1,
      openIssues: 0,
      pushedAt: "2026-12-14T10:00:00Z",
    },
    scannerVersion: "1.4.0",
    scannedAt: "2026-12-14T10:07:00Z",
    securityReport: {
      riskTier: "low",
      capabilities: ["runs_shell_hooks"],
      findingCounts: { critical: 0, high: 0, medium: 1, low: 0 },
      findings: [
        {
          id: "SEC-001",
          severity: "medium",
          file: "hooks/status.sh",
          line: 4,
          githubBlobUrl: "https://github.com/wassim-azi/agy-powerline/blob/abcdef1234567890abcdef1234567890abcdef12/hooks/status.sh#L4",
          message: "Runs shell command | inspect args",
        },
      ],
    },
    ...overrides,
  };
}

describe("buildIssueOpsAuditResult", () => {
  it("formats indexed slim v2 summary using detailDoc without throwing on missing v1 fields", () => {
    const detailDoc = makeSampleDetailDoc();
    const v2Entry = buildV2IndexEntry(detailDoc);
    assert.equal(v2Entry.release, undefined);
    assert.equal(v2Entry.repoUrl, undefined);
    assert.equal(v2Entry.surface.uiSlots, undefined);

    const res = buildIssueOpsAuditResult({
      summary: {
        status: "indexed",
        id: detailDoc.id,
        indexEntry: v2Entry,
        findings: detailDoc.securityReport.findings,
      },
      detailDoc,
      targetRepo: detailDoc.id,
      publishedChange: true,
    });

    assert.equal(res.label, "indexed");
    assert.equal(res.stateReason, "completed");
    assert.match(res.comment, /### Indexed Successfully: `wassim-azi\/agy-powerline`/);
    assert.match(res.comment, /`1\.2\.0` \(`v1\.2\.0`\)/);
    assert.match(res.comment, /\[`abcdef123456`\]\(https:\/\/github\.com\/wassim-azi\/agy-powerline\/commit\/abcdef1234567890abcdef1234567890abcdef12\)/);
    assert.match(res.comment, /`0123456789abcdef\.\.\.`/);
    assert.match(res.comment, /Yes \(sidebar, statusBar\)/);
    assert.match(res.comment, /Deploying to GitHub Pages now/);
    assert.match(res.comment, /Runs shell command \\\| inspect args/);
  });

  it("formats cached slim v2 summary using summary.detail and falls back to detailDoc findings", () => {
    const detailDoc = makeSampleDetailDoc({
      surface: { hasSidebarUi: false, uiSlots: [], components: [] },
    });
    const v2Entry = buildV2IndexEntry(detailDoc);

    const res = buildIssueOpsAuditResult({
      summary: {
        status: "cached",
        id: detailDoc.id,
        indexEntry: v2Entry,
        detail: {
          repoUrl: detailDoc.repoUrl,
          release: detailDoc.release,
          surface: detailDoc.surface,
        },
      },
      detailDoc,
      targetRepo: detailDoc.id,
      publishedChange: false,
    });

    assert.equal(res.label, "indexed");
    assert.equal(res.stateReason, "completed");
    assert.match(res.comment, /### Already Up to Date: `wassim-azi\/agy-powerline`/);
    assert.match(res.comment, /\| \*\*Sidebar UI\*\* \| No \|/);
    assert.match(res.comment, /No index changes required/);
    assert.match(res.comment, /`SEC-001`/);
  });

  it("degrades gracefully when detailDoc and release fields are absent and truncates > 15 findings", () => {
    const detailDoc = makeSampleDetailDoc({
      surface: { hasSidebarUi: true, components: ["PanelA"] },
    });
    const v2Entry = buildV2IndexEntry(detailDoc);
    const findings = Array.from({ length: 18 }, (_, i) => ({
      id: `RULE-${i + 1}`,
      severity: "low",
      file: `src/file-${i + 1}.js`,
      line: i + 1,
      githubBlobUrl: `https://example.com/${i + 1}`,
      message: `Finding ${i + 1}`,
    }));

    const res = buildIssueOpsAuditResult({
      summary: {
        status: "indexed",
        id: v2Entry.id,
        indexEntry: v2Entry,
        findings,
      },
      detailDoc: null,
      targetRepo: v2Entry.id,
      publishedChange: true,
    });

    assert.equal(res.label, "indexed");
    assert.match(res.comment, /\| \*\*Version \/ Ref\*\* \| `1\.2\.0` \|/);
    assert.match(res.comment, /\| \*\*Pinned Commit\*\* \| N\/A \|/);
    assert.match(res.comment, /\| \*\*Tree SHA-256\*\* \| N\/A \|/);
    assert.match(res.comment, /\| \*\*Sidebar UI\*\* \| Yes \(PanelA\) \|/);
    assert.match(res.comment, /\.\.\.and 3 more finding\(s\) in the published detail JSON\./);
  });

  it("reports step failures and job failures as rejected errors", () => {
    const res = buildIssueOpsAuditResult({
      summary: { status: "indexed", indexEntry: { id: "owner/repo" } },
      targetRepo: "owner/repo",
      stepOutcomes: { validate: "failure", sign: "skipped" },
      jobStatus: "failure",
      runUrl: "https://github.com/Domush/antigravity-plugin-registry/actions/runs/123",
    });

    assert.equal(res.label, "rejected");
    assert.equal(res.stateReason, "not_planned");
    assert.match(res.comment, /### Could Not Index `owner\/repo`/);
    assert.match(res.comment, /validate-output\.mjs/);
    assert.match(res.comment, /View workflow run/);
  });

  it("reports missing crawl-summary.json cleanly", () => {
    const res = buildIssueOpsAuditResult({
      summary: null,
      targetRepo: "owner/repo",
      runUrl: "https://github.com/Domush/antigravity-plugin-registry/actions/runs/123",
    });

    assert.equal(res.label, "rejected");
    assert.match(res.comment, /Crawler exited without writing crawl-summary\.json\./);
  });

  it("compacts v2 index entries by omitting avatarUrl, stripping boilerplate tags, and capping summary length", () => {
    assert.deepEqual(
      selectIndexTags([
        "agy",
        "antigravity",
        "antigravity-plugin",
        "latex",
        "pdf",
        "LaTeX",
        "academic",
        "writing",
        "editor",
        "extra",
      ]),
      ["latex", "pdf", "academic", "writing", "editor"]
    );

    const longSummary = "A ".repeat(90).trim();
    const entry = buildV2IndexEntry(
      makeSampleDetailDoc({
        summary: longSummary,
        tags: ["agy-plugin", "antigravity", "google-antigravity", "productivity", "notes"],
      })
    );
    assert.equal("avatarUrl" in entry.author, false);
    assert.ok(entry.summary.length <= 120);
    assert.equal(entry.summary.endsWith("…"), true);
    assert.deepEqual(entry.tags, ["productivity", "notes"]);
  });
});
