import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import {
  parseSemgrepReport,
  runSemgrepScan,
} from "../scripts/lib/scanner-passes.mjs";
import { TEST_SHA, withTempDir } from "./scanner-test-helpers.mjs";

describe("runSemgrepScan & parseSemgrepReport — requires login snippet replacement", () => {
  it("replaces 'requires login' and blank Semgrep snippets with real source lines from sandboxDir", async () => {
    await withTempDir(async (sandboxDir) => {
      const serverPath = path.join(sandboxDir, "src", "server.mjs");
      await fs.mkdir(path.dirname(serverPath), { recursive: true });
      await fs.writeFile(
        serverPath,
        [
          'import { execSync } from "node:child_process";',
          "export function runTool(arg) {",
          "  const out = execSync(",
          '    `git status ${arg}`',
          "  );",
          "  return out;",
          "}",
          "",
        ].join("\n"),
        "utf8"
      );

      const mockSemgrepStdout = JSON.stringify({
        results: [
          {
            check_id: "scanner.CODE_JS_PROCESS_SPAWN",
            path: serverPath,
            start: { line: 3, col: 15 },
            end: { line: 5, col: 4 },
            extra: {
              severity: "ERROR",
              message: "Spawns an external OS process via node:child_process.",
              lines: "requires login",
              metadata: { agySeverity: "high", capability: "process_spawn" },
            },
          },
          {
            check_id: "scanner.CODE_JS_FS_WRITE",
            path: "src/server.mjs",
            start: { line: 8, col: 1 },
            end: { line: 8, col: 1 },
            extra: {
              severity: "WARNING",
              message: "Writes files.",
              lines: "  Requires Login \n",
              metadata: { agySeverity: "medium", capability: "fs_write_workspace" },
            },
          },
          {
            check_id: "scanner.CODE_JS_NETWORK",
            path: "src/missing.mjs",
            start: { line: 12, col: 1 },
            end: { line: 12, col: 20 },
            extra: {
              severity: "WARNING",
              message: "Network request.",
              lines: "",
              metadata: { agySeverity: "medium", capability: "network_outbound" },
            },
          },
          {
            check_id: "scanner.CODE_JS_DYNAMIC_EXEC",
            path: "src/inline.mjs",
            start: { line: 2, col: 1 },
            end: { line: 2, col: 15 },
            extra: {
              severity: "ERROR",
              message: "Dynamic eval.",
              lines: "  eval(userCode);  ",
              metadata: { agySeverity: "high", capability: "dynamic_code_exec" },
            },
          },
          {
            check_id: "scanner.IGNORED_TRAVERSAL",
            path: "../outside.mjs",
            start: { line: 1, col: 1 },
            extra: { lines: "requires login" },
          },
        ],
      });

      const res = await runSemgrepScan({
        sandboxDir,
        repoFullName: "acme/tool",
        sha: TEST_SHA,
        execSemgrepFn: async () => mockSemgrepStdout,
      });

      assert.equal(res.findings.length, 4);
      assert.ok(res.capabilities.has("process_spawn"));
      assert.ok(res.capabilities.has("dynamic_code_exec"));

      const [f0, f1, f2, f3] = res.findings;
      assert.equal(f0.file, "src/server.mjs");
      assert.equal(f0.line, 3);
      assert.equal(f0.snippet, "const out = execSync( `git status ${arg}` );");
      assert.doesNotMatch(f0.snippet, /requires login/i);

      // Line 8 is blank in src/server.mjs -> falls back to (line 8)
      assert.equal(f1.snippet, "(line 8)");

      // Unreadable/missing file -> falls back to (line 12)
      assert.equal(f2.snippet, "(line 12)");

      // Real extra.lines is preserved and cleaned
      assert.equal(f3.snippet, "eval(userCode);");
    });
  });

  it("never emits 'requires login' even if a file line literally contains that phrase", async () => {
    await withTempDir(async (sandboxDir) => {
      const target = path.join(sandboxDir, "auth.mjs");
      await fs.writeFile(target, "requires login\n", "utf8");

      const res = await parseSemgrepReport({
        sandboxDir,
        repoFullName: "acme/tool",
        sha: TEST_SHA,
        report: {
          results: [
            {
              check_id: "scanner.RULE",
              path: "auth.mjs",
              start: { line: 1 },
              end: { line: 1 },
              extra: { lines: "requires login" },
            },
          ],
        },
      });

      assert.equal(res.findings.length, 1);
      assert.equal(res.findings[0].snippet, "(line 1)");
    });
  });

  it("allows inside-sandbox paths starting with '..' segment prefix (..hidden/tool.mjs) and validates error paths", async () => {
    await withTempDir(async (sandboxDir) => {
      const hiddenFile = path.join(sandboxDir, "..hidden", "tool.mjs");
      await fs.mkdir(path.dirname(hiddenFile), { recursive: true });
      await fs.writeFile(hiddenFile, "const ok = true;\n", "utf8");

      const res = await parseSemgrepReport({
        sandboxDir,
        repoFullName: "acme/tool",
        sha: TEST_SHA,
        report: {
          results: [
            {
              check_id: "scanner.RULE",
              path: "..hidden/tool.mjs",
              start: { line: 1 },
              end: { line: 1 },
              extra: { lines: "requires login" },
            },
            {
              check_id: "scanner.RULE",
              path: "a/../outside.mjs",
              start: { line: 1 },
              extra: { lines: "requires login" },
            },
          ],
        },
      });
      assert.equal(res.findings.length, 1);
      assert.equal(res.findings[0].file, "..hidden/tool.mjs");
      assert.equal(res.findings[0].snippet, "const ok = true;");

      // parseSemgrepReport entry validation
      await assert.rejects(
        () => parseSemgrepReport({ report: null, sandboxDir, repoFullName: "acme/tool", sha: TEST_SHA }),
        { name: "TypeError", message: /parsed Semgrep report object/ }
      );
      await assert.rejects(
        () => parseSemgrepReport({ report: {}, sandboxDir: "", repoFullName: "acme/tool", sha: TEST_SHA }),
        { name: "TypeError", message: /requires sandboxDir, repoFullName, and sha/ }
      );
      await assert.rejects(
        () => parseSemgrepReport({ report: {}, sandboxDir, repoFullName: "", sha: TEST_SHA }),
        { name: "TypeError", message: /requires sandboxDir, repoFullName, and sha/ }
      );
      await assert.rejects(
        () => parseSemgrepReport({ report: {}, sandboxDir, repoFullName: "acme/tool", sha: "" }),
        { name: "TypeError", message: /requires sandboxDir, repoFullName, and sha/ }
      );

      // runSemgrepScan invalid JSON parse error
      await assert.rejects(
        () =>
          runSemgrepScan({
            sandboxDir,
            repoFullName: "acme/tool",
            sha: TEST_SHA,
            execSemgrepFn: async () => "{not-json",
          }),
        /Failed parsing Semgrep JSON output/
      );

      // runSemgrepScan ENOENT with allowMissingSemgrep: false vs true
      const enoentErr = Object.assign(new Error("spawn semgrep ENOENT"), { code: "ENOENT" });
      await assert.rejects(
        () =>
          runSemgrepScan({
            sandboxDir,
            repoFullName: "acme/tool",
            sha: TEST_SHA,
            allowMissingSemgrep: false,
            execSemgrepFn: async () => {
              throw enoentErr;
            },
          }),
        /Semgrep execution failed/
      );

      const skipped = await runSemgrepScan({
        sandboxDir,
        repoFullName: "acme/tool",
        sha: TEST_SHA,
        allowMissingSemgrep: true,
        execSemgrepFn: async () => {
          throw enoentErr;
        },
      });
      assert.equal(skipped.findings.length, 0);
      assert.equal(skipped.capabilities.size, 0);
    });
  });

  it("forwards r.start.col cleanly when classifying same-line multi-call JS process spawns", async () => {
    await withTempDir(async (sandboxDir) => {
      const target = path.join(sandboxDir, "multi.mjs");
      const line = 'spawn("git", ["status"]); spawn("git", ["status"], { shell: true });';
      await fs.writeFile(
        target,
        `import { spawn } from "node:child_process";\n${line}\n`,
        "utf8"
      );

      const res = await parseSemgrepReport({
        sandboxDir,
        repoFullName: "acme/tool",
        sha: TEST_SHA,
        report: {
          results: [
            {
              check_id: "scanner.CODE_JS_PROCESS_SPAWN",
              path: "multi.mjs",
              start: { line: 2, col: 1 },
              end: { line: 2, col: 25 },
              extra: {
                severity: "ERROR",
                message: "Spawns an external OS process.",
                lines: line,
                metadata: { agySeverity: "high", capability: "process_spawn" },
              },
            },
            {
              check_id: "scanner.CODE_JS_PROCESS_SPAWN",
              path: "multi.mjs",
              start: { line: 2, col: 27 },
              end: { line: 2, col: 68 },
              extra: {
                severity: "ERROR",
                message: "Spawns an external OS process.",
                lines: line,
                metadata: { agySeverity: "high", capability: "process_spawn" },
              },
            },
          ],
        },
      });

      assert.equal(res.findings.length, 2);
      assert.equal(res.findings[0].severity, "medium");
      assert.equal(res.findings[1].severity, "high");
    });
  });
});
