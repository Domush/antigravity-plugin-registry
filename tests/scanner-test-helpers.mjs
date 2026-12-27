import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateAndParsePlugin } from "../scripts/crawl.mjs";
import { scanPluginSecurity } from "../scripts/security-scanner.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SEMGREP_RULES_PATH = path.resolve(__dirname, "../scanner/semgrep-rules.yml");
export const TEST_SHA = "abcdef0123456789abcdef0123456789abcdef01";

export async function withTempDir(fn, prefix = "agy-sec-test-") {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export async function writeFixtureFiles(rootDir, fileMap) {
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

export function makeMockRepo(id) {
  const [owner] = id.split("/");
  return {
    full_name: id,
    description: `Fixture repo ${id}`,
    html_url: `https://github.com/${id}`,
    default_branch: "main",
    stargazers_count: 10,
    forks_count: 1,
    open_issues_count: 0,
    pushed_at: "2026-11-26T12:00:00Z",
    license: { spdx_id: "MIT" },
    topics: ["agy-plugin"],
    owner: {
      login: owner,
      avatar_url: "https://avatars.githubusercontent.com/u/1?v=4",
      html_url: `https://github.com/${owner}`,
    },
  };
}

export async function scanFixture(id, fileMap) {
  return withTempDir(async (dir) => {
    const files = await writeFixtureFiles(dir, fileMap);
    const repo = makeMockRepo(id);
    const parsed = await validateAndParsePlugin(dir, files, repo);
    assert.equal(parsed.valid, true, `Fixture ${id} failed validation: ${parsed.reason}`);

    const result = await scanPluginSecurity({
      sandboxDir: dir,
      files,
      parsed,
      repoFullName: id,
      sha: TEST_SHA,
      scannerVersion: "1.1.0",
      skipSemgrep: true,
    });

    // Enforce index/detail parity invariant on every fixture
    const counted = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const f of result.findings) {
      counted[f.severity] += 1;
      assert.ok(
        f.githubBlobUrl.startsWith(`https://github.com/${id}/blob/${TEST_SHA}/${f.file}#L${f.line}`),
        `Unexpected blob URL: ${f.githubBlobUrl}`
      );
    }
    assert.deepEqual(result.findingCounts, counted);
    return result;
  });
}

export function extractSemgrepRule(yamlText, ruleId) {
  const escapedId = ruleId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockMatch = yamlText.match(
    new RegExp(`- id:\\s*${escapedId}[\\s\\S]*?(?=\\n\\s*#|\\n\\s*- id:|$)`)
  );
  assert.ok(blockMatch, `${ruleId} rule block not found in semgrep-rules.yml`);
  const block = blockMatch[0];

  const severityMatch = block.match(/^\s*severity:\s*(.+)$/m);
  assert.ok(severityMatch, `${ruleId} severity not found`);
  const severity = severityMatch[1].trim();

  const agySevMatch = block.match(/^\s*agySeverity:\s*(.+)$/m);
  const capabilityMatch = block.match(/^\s*capability:\s*(.+)$/m);

  const msgMatch = block.match(/^\s*message:\s*(.+)$/m);
  assert.ok(msgMatch, `${ruleId} message not found`);
  const message = msgMatch[1].trim();

  const regexMatch = block.match(/^\s*(?:-\s*)?pattern-regex:\s*'((?:[^']|'')*)'\s*$/m);
  assert.ok(regexMatch, `${ruleId} pattern-regex not found`);
  const rawPattern = regexMatch[1].replace(/''/g, "'");
  const flags = rawPattern.startsWith("(?i)") ? "i" : "";
  const patternBody = rawPattern.startsWith("(?i)") ? rawPattern.slice(4) : rawPattern;
  return {
    severity,
    agySeverity: agySevMatch ? agySevMatch[1].trim() : "",
    capability: capabilityMatch ? capabilityMatch[1].trim() : "",
    message,
    regex: new RegExp(patternBody, flags),
  };
}
