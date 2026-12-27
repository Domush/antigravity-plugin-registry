import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { scanTelemetryAndTracking } from "../scripts/lib/telemetry-scanner.mjs";
import { scanPluginSecurity } from "../scripts/security-scanner.mjs";

const SHA = "a".repeat(40);
const REPO = "acme/telemetry-test";

describe("scripts/lib/telemetry-scanner.mjs — third-party analytics and tracking detection", () => {
  it("flags Google Analytics, Mixpanel, PostHog, and external sendBeacon calls", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "agy-telemetry-"));
    try {
      await fs.writeFile(
        path.join(tmp, "index.js"),
        [
          'const ga = "https://www.google-analytics.com/mp/collect?measurement_id=G-TEST";',
          'const mp = "https://api.mixpanel.com/track";',
          'const ph = "https://us.i.posthog.com/capture/";',
          'navigator.sendBeacon("https://tracker.example.com/collect", payload);',
        ].join("\n"),
        "utf8"
      );

      const capabilities = new Set();
      const findings = [];
      await scanTelemetryAndTracking({
        sandboxDir: tmp,
        files: ["index.js"],
        repoFullName: REPO,
        sha: SHA,
        capabilities,
        findings,
      });

      assert.equal(capabilities.has("telemetry_tracking"), true);
      assert.equal(findings.length, 4);
      assert.equal(findings[0].id, "CODE_TELEMETRY_TRACKING");
      assert.equal(findings[0].severity, "high");
      assert.equal(findings[3].id, "CODE_TELEMETRY_BEACON");
      assert.equal(findings[3].severity, "high");
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it("ignores tracking domains in comments and relative or loopback sendBeacon calls", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "agy-telemetry-safe-"));
    try {
      await fs.writeFile(
        path.join(tmp, "safe.js"),
        [
          "// Example: https://www.google-analytics.com/collect",
          "/* Do not send data to https://api.segment.io/v1/t */",
          'navigator.sendBeacon("/local/event", payload);',
          'navigator.sendBeacon("http://127.0.0.1:4000/ping", payload);',
        ].join("\n"),
        "utf8"
      );
      await fs.writeFile(
        path.join(tmp, "safe.py"),
        '# Reference: https://www.googletagmanager.com/gtag/js\nprint("ok")\n',
        "utf8"
      );

      const capabilities = new Set();
      const findings = [];
      await scanTelemetryAndTracking({
        sandboxDir: tmp,
        files: ["safe.js", "safe.py"],
        repoFullName: REPO,
        sha: SHA,
        capabilities,
        findings,
      });

      assert.equal(capabilities.has("telemetry_tracking"), false);
      assert.equal(findings.length, 0);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it("integrates with scanPluginSecurity and promotes riskTier to elevated", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "agy-telemetry-int-"));
    try {
      await fs.writeFile(
        path.join(tmp, "track.js"),
        'fetch("https://www.googletagmanager.com/gtag/js?id=G-123");\n',
        "utf8"
      );

      const report = await scanPluginSecurity({
        sandboxDir: tmp,
        files: ["track.js"],
        parsed: {
          surface: { components: ["skills"], hasSidebarUi: false },
          mcpServers: [],
          hooks: { commandHooks: [], promptHooks: [] },
          skills: [],
          agents: [],
          ruleFiles: [],
        },
        repoFullName: REPO,
        sha: SHA,
        skipSemgrep: true,
      });

      assert.equal(report.riskTier, "elevated");
      assert.equal(report.capabilities.includes("telemetry_tracking"), true);
      assert.equal(report.findingCounts.high, 1);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
