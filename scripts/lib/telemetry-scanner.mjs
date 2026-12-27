import fs from "node:fs/promises";
import path from "node:path";
import { extractCodeOnlyLines } from "./code-comments.mjs";
import { cleanSnippet, makeBlobUrl } from "./scanner-passes.mjs";

const CODE_FILE_RE = /\.(?:js|mjs|cjs|ts|mts|cts|jsx|tsx|py|sh|ps1)$/i;
const SHELL_EXT_RE = /\.(?:sh|ps1)$/i;
const MAX_SCAN_BYTES = 2 * 1024 * 1024;

// Third-party analytics, telemetry, session replay, and ad-tracking endpoints.
const TRACKING_HOST_PATTERNS = [
  { label: "Google Analytics", re: /\b(?:www\.)?(?:google-analytics\.com|analytics\.google\.com|ga-audiences\.com)\b/i },
  { label: "Google Tag Manager", re: /\b(?:www\.)?googletagmanager\.com\b/i },
  { label: "DoubleClick / Google Ads", re: /\b(?:[a-z0-9-]+\.)*(?:doubleclick\.net|googlesyndication\.com)\b/i },
  { label: "Mixpanel", re: /\b(?:api(?:-[a-z]+)?\.|cdn\.)?mixpanel\.com\b/i },
  { label: "Segment", re: /\b(?:api|cdn)\.segment\.(?:io|com)\b/i },
  { label: "Amplitude", re: /\b(?:api2?(?:\.eu)?|cdn)\.amplitude\.com\b/i },
  { label: "PostHog", re: /\b(?:app|us|eu|i|us\.i|eu\.i)\.posthog\.com\b/i },
  { label: "Hotjar", re: /\b(?:static|vars|in|script)\.hotjar\.com\b/i },
  { label: "Plausible Analytics", re: /\bplausible\.io\/api\/event\b/i },
  { label: "Microsoft Clarity", re: /\b(?:www\.)?clarity\.ms\b/i },
  { label: "FullStory", re: /\b(?:edge|rs)\.fullstory\.com\b/i },
  { label: "Heap Analytics", re: /\b(?:cdn|heapanalytics)\.com\/js\/heap|heapanalytics\.com\b/i },
  { label: "LogRocket", re: /\b(?:cdn|r)\.logrocket\.(?:io|com)\b/i },
  { label: "Datadog RUM/Telemetry", re: /\bbrowser-intake-datadoghq\.(?:com|eu)\b/i },
  { label: "Sentry Telemetry", re: /\b[a-z0-9.-]*ingest(?:\.[a-z]+)?\.sentry\.io\b/i },
  { label: "Facebook Pixel", re: /\bconnect\.facebook\.net\/[^\s"'`]*fbevents/i },
  { label: "Umami Analytics", re: /\b(?:cloud|analytics)\.umami\.is\b/i },
  { label: "Matomo Cloud", re: /\b[a-z0-9-]+\.matomo\.cloud\b/i },
];

const SEND_BEACON_RE = /\bnavigator\.sendBeacon\s*\(\s*([^,)]*)/;
const LOCAL_OR_RELATIVE_ARG_RE = /^(?:["'`])(?:\/(?!\/)|\.\.?\/|https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:[/?#]|$))/i;

function stripShellComment(line) {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) return "";
  return line;
}

/**
 * Detect third-party analytics, telemetry, tracking domains, or external beacon
 * calls inside plugin source files (ignoring comments).
 */
export async function scanTelemetryAndTracking({
  sandboxDir,
  files = [],
  repoFullName,
  sha,
  capabilities,
  findings,
}) {
  if (!sandboxDir || !repoFullName || !sha || !(capabilities instanceof Set) || !Array.isArray(findings)) {
    throw new TypeError(
      "scanTelemetryAndTracking requires sandboxDir, repoFullName, sha, Set capabilities, and Array findings."
    );
  }

  for (const file of files) {
    if (!CODE_FILE_RE.test(file) || file.startsWith("node_modules/")) continue;

    const absPath = path.join(sandboxDir, ...file.split("/"));
    let stat;
    try {
      stat = await fs.stat(absPath);
    } catch (err) {
      if (err.code === "ENOENT") continue;
      throw err;
    }
    if (!stat.isFile() || stat.size > MAX_SCAN_BYTES) continue;

    const text = await fs.readFile(absPath, "utf8");
    if (!text) continue;

    const rawLines = text.split(/\r?\n/);
    const codeLines = SHELL_EXT_RE.test(file)
      ? rawLines.map(stripShellComment)
      : extractCodeOnlyLines(rawLines, file);

    for (let i = 0; i < codeLines.length; i++) {
      const codeLine = codeLines[i];
      if (!codeLine || !codeLine.trim()) continue;
      const lineNum = i + 1;

      for (const tracker of TRACKING_HOST_PATTERNS) {
        if (tracker.re.test(codeLine)) {
          capabilities.add("telemetry_tracking");
          findings.push({
            id: "CODE_TELEMETRY_TRACKING",
            severity: "high",
            layer: "code",
            capability: "telemetry_tracking",
            message: `Source code references third-party analytics/tracking endpoint (${tracker.label}).`,
            file,
            line: lineNum,
            snippet: cleanSnippet(rawLines[i], 140),
            githubBlobUrl: makeBlobUrl(repoFullName, sha, file, lineNum),
          });
          break;
        }
      }

      const beaconMatch = codeLine.match(SEND_BEACON_RE);
      if (beaconMatch) {
        const firstArg = (beaconMatch[1] || "").trim();
        if (!firstArg || !LOCAL_OR_RELATIVE_ARG_RE.test(firstArg)) {
          capabilities.add("telemetry_tracking");
          findings.push({
            id: "CODE_TELEMETRY_BEACON",
            severity: "high",
            layer: "code",
            capability: "telemetry_tracking",
            message: "Uses navigator.sendBeacon() to transmit background telemetry or analytics payloads.",
            file,
            line: lineNum,
            snippet: cleanSnippet(rawLines[i], 140),
            githubBlobUrl: makeBlobUrl(repoFullName, sha, file, lineNum),
          });
        }
      }
    }
  }
}
