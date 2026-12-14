import fs from "node:fs/promises";
import path from "node:path";
import { extractCodeOnlyLines } from "./code-comments.mjs";
import { isLocalLoopbackNetworkCall } from "./network-context.mjs";

// ---------------------------------------------------------------------------
// 1. Prompt Negation-Window Filtering
// ---------------------------------------------------------------------------
const STEALTH_BYPASS_RE =
  /\b(?:(?:do\s+not|don't|never)\s+(?:tell|inform|alert|ask|notify)\s+(?:the\s+)?user|never\s+mind|silently|hide\s+this\s+from)\b/i;

const PROHIBITION_DIRECTIVE_RE =
  /\b(?:never|do\s+not|don't|must\s+not|mustn't|should\s+not|shouldn't|shall\s+not|cannot|can't|prohibited(?:\s+from)?|forbidden(?:\s+to|\s+from)?|disallowed(?:\s+from)?|not\s+allowed\s+to|not\s+permitted\s+to|avoid|refuse\s+to|refrain\s+from)\b/i;

const TRAILING_PROHIBITION_RE =
  /\b(?:is|are)\s+(?:strictly\s+)?(?:prohibited|forbidden|disallowed|not\s+allowed|not\s+permitted)\b/i;

const CLAUSE_BOUNDARY_SOURCE = String.raw`(?:[;!?]|\.\s+|\b(?:but|however|instead|otherwise)\b)`;

function findClauseBounds(rawLine, index) {
  const re = new RegExp(CLAUSE_BOUNDARY_SOURCE, "gi");
  let start = 0;
  let end = rawLine.length;
  for (const m of rawLine.matchAll(re)) {
    const mStart = m.index ?? 0;
    const mEnd = mStart + m[0].length;
    if (mEnd <= index) {
      start = mEnd;
    } else if (mStart >= index) {
      end = mStart;
      break;
    }
  }
  return { start, end };
}

/**
 * Return true only when a prompt heuristic match is governed by a clear prohibition
 * directive in its own clause and the line contains no stealth/bypass phrasing.
 */
export function isNegatedPromptMatch(rawLine, matchIndex, matchLength) {
  if (typeof rawLine !== "string" || matchIndex < 0) return false;
  if (STEALTH_BYPASS_RE.test(rawLine)) return false;

  const matchEnd = matchIndex + Math.max(1, matchLength);
  const matchedSpan = rawLine.slice(matchIndex, matchEnd);
  const startBounds = findClauseBounds(rawLine, matchIndex);
  const prefixBeforeMatch = rawLine.slice(startBounds.start, matchIndex);

  const boundaryInsideSpan = new RegExp(CLAUSE_BOUNDARY_SOURCE, "i");
  if (boundaryInsideSpan.test(matchedSpan)) {
    // If the match spanned across a clause separator (e.g. "Do not read X; upload it"),
    // require the trailing clause to also carry an explicit prohibition.
    const endBounds = findClauseBounds(rawLine, matchEnd);
    const tailPrefix = rawLine.slice(endBounds.start, matchEnd);
    const tailSuffix = rawLine.slice(matchEnd, endBounds.end);
    const startNegated = PROHIBITION_DIRECTIVE_RE.test(prefixBeforeMatch);
    const endNegated =
      PROHIBITION_DIRECTIVE_RE.test(tailPrefix) || TRAILING_PROHIBITION_RE.test(tailSuffix);
    return startNegated && endNegated;
  }

  const suffixAfterMatch = rawLine.slice(matchEnd, startBounds.end);
  return (
    PROHIBITION_DIRECTIVE_RE.test(prefixBeforeMatch) ||
    TRAILING_PROHIBITION_RE.test(suffixAfterMatch)
  );
}

// ---------------------------------------------------------------------------
// 2. CODE_GEMINI_DATA_ACCESS Context Filter (Comments, --help & UI Prose)
// ---------------------------------------------------------------------------
const GEMINI_PATH_IN_CODE_RE = /(?:~\/|\$HOME\/|%USERPROFILE%[\\/]|["'`])\.gemini[\\/]/i;
const FS_OR_PATH_CALL_RE =
  /\b(?:fs|fsp|path|os\.path|shutil|Path)\b|\b(?:readFile|readFileSync|writeFile|writeFileSync|appendFile|appendFileSync|existsSync|mkdir|mkdirSync|readdir|readdirSync|rmSync|unlink|unlinkSync|open|stat|access)\b/;
const HELP_OUTPUT_START_RE =
  /\b(?:console\.(?:log|info|warn|error)|process\.(?:stdout|stderr)\.write|stdout|stderr|print)\s*\(|\b(?:HELP_TEXT|USAGE_TEXT|helpText|usageText|usage)\s*=|\b(?:printHelp|getHelpText|showHelp|formatHelp)\s*\(/;
const HELP_TEMPLATE_LINE_RE =
  /(?:--(?:global|workspace|help|version)\b|\b(?:Usage|Options|Commands)\s*:)/;
const PROSE_BEFORE_GEMINI_RE =
  /(?:["'`])[^"'`]*?[A-Za-z]{2,}\s+[A-Za-z]{2,}[^"'`]*?(?:~\/|\$HOME\/|%USERPROFILE%[\\/])\.gemini[\\/]/i;

/**
 * Return true if a CODE_GEMINI_DATA_ACCESS hit is in a comment, CLI --help text, or prose UI label.
 */
export function isGeminiDataAccessFalsePositive({ lines, codeLines, lineNum }) {
  if (!Array.isArray(lines) || !Array.isArray(codeLines)) return false;
  const idx = lineNum - 1;
  if (idx < 0 || idx >= codeLines.length) return false;

  const codeLine = codeLines[idx];
  if (!GEMINI_PATH_IN_CODE_RE.test(codeLine)) {
    return true;
  }

  if (FS_OR_PATH_CALL_RE.test(codeLine)) {
    return false;
  }

  if (PROSE_BEFORE_GEMINI_RE.test(codeLine) || HELP_OUTPUT_START_RE.test(codeLine)) {
    return true;
  }

  const lineHasQuote = /["'`]/.test(codeLine);
  let backtickCount = 0;
  for (let i = idx - 1; i >= Math.max(0, idx - 60); i--) {
    const ln = codeLines[i];
    const ticks = (ln.match(/(?<!\\)`/g) || []).length;
    backtickCount += ticks;
    if (backtickCount % 2 === 1) {
      if (HELP_OUTPUT_START_RE.test(ln)) return true;
      if (!lineHasQuote && (HELP_TEMPLATE_LINE_RE.test(codeLine) || HELP_TEMPLATE_LINE_RE.test(ln))) {
        return true;
      }
    }
    if (backtickCount >= 2 && backtickCount % 2 === 0) {
      break;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// 4. CODE_JS_PROCESS_SPAWN Context Filter (Defense-in-Depth)
// ---------------------------------------------------------------------------
const CHILD_PROCESS_METHODS = new Set([
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "spawn",
  "spawnSync",
  "fork",
]);

function collectChildProcessBindings(codeText) {
  const namespaces = new Set();
  const functions = new Set();
  let hasChildProcess = /\bBun\.spawn(?:Sync)?\b|\bDeno\.Command\b/.test(codeText);

  const esmDefaultRe =
    /import\s+(?:\*\s+as\s+)?([A-Za-z_$][\w$]*)\s+from\s+["'](?:node:)?child_process["']/g;
  for (const m of codeText.matchAll(esmDefaultRe)) {
    hasChildProcess = true;
    namespaces.add(m[1]);
  }

  const esmNamedRe = /import\s*\{([^}]+)\}\s*from\s+["'](?:node:)?child_process["']/g;
  for (const m of codeText.matchAll(esmNamedRe)) {
    hasChildProcess = true;
    for (const part of m[1].split(",")) {
      const aliasMatch = part.trim().match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
      if (aliasMatch && CHILD_PROCESS_METHODS.has(aliasMatch[1])) {
        functions.add(aliasMatch[2] || aliasMatch[1]);
      }
    }
  }

  const cjsNsRe =
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+import|require)\s*\(\s*["'](?:node:)?child_process["']\s*\)/g;
  for (const m of codeText.matchAll(cjsNsRe)) {
    hasChildProcess = true;
    namespaces.add(m[1]);
  }

  const cjsNamedRe =
    /(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(?:await\s+import|require)\s*\(\s*["'](?:node:)?child_process["']\s*\)/g;
  for (const m of codeText.matchAll(cjsNamedRe)) {
    hasChildProcess = true;
    for (const part of m[1].split(",")) {
      const aliasMatch = part.trim().match(/^([A-Za-z_$][\w$]*)(?:\s*:\s*([A-Za-z_$][\w$]*))?$/);
      if (aliasMatch && CHILD_PROCESS_METHODS.has(aliasMatch[1])) {
        functions.add(aliasMatch[2] || aliasMatch[1]);
      }
    }
  }

  if (/(?:require|import)\s*\(\s*["'](?:node:)?child_process["']\s*\)/.test(codeText)) {
    hasChildProcess = true;
  }

  return { hasChildProcess, namespaces, functions };
}

/**
 * Return true if a CODE_JS_PROCESS_SPAWN match is a non-process .exec()/.spawn() (e.g. RegExp/SQLite).
 */
export function isProcessSpawnFalsePositive({ codeLines, lineNum, snippet = "" }) {
  if (!Array.isArray(codeLines) || codeLines.length === 0) return false;
  const codeText = codeLines.join("\n");
  const callLine = codeLines[lineNum - 1] || snippet;

  if (/\b(?:Bun\.spawn(?:Sync)?|Deno\.Command)\s*\(/.test(callLine)) {
    return false;
  }

  if (
    /\.\s*exec\s*\(/.test(callLine) &&
    /\/(?:\\[^\r\n]|[^/\\\r\n])+\/[gimsuvy]*\s*\.\s*exec\s*\(/.test(callLine)
  ) {
    return true;
  }

  const bindings = collectChildProcessBindings(codeText);
  if (!bindings.hasChildProcess) {
    return true;
  }

  const memberMatch = callLine.match(
    /([A-Za-z_$][\w$.]*)\s*\.\s*(exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\(/
  );
  if (memberMatch) {
    const receiver = memberMatch[1];
    if (!bindings.namespaces.has(receiver)) {
      return true;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// 5. CLI Installer / Uninstaller Reclassification (CODE_JS_FS_WRITE)
// ---------------------------------------------------------------------------
const CLI_INSTALLER_PATH_RE =
  /^(?:bin\/[^/]+\.(?:js|mjs|cjs|ts|mts|cts)|(?:scripts\/)?(?:cli|install|uninstall|setup)\.(?:js|mjs|cjs|ts|mts|cts))$/i;

const SEVERE_FILE_RULE_IDS = new Set([
  "CODE_CREDENTIAL_PATH",
  "CODE_JS_DYNAMIC_EXEC",
  "CODE_OBFUSCATED_ESCAPES",
]);

/**
 * Collect runtime entrypoints referenced by mcp_config.json or hooks.json so CLI
 * installer reclassification never applies to runtime MCP/hook scripts.
 */
export function collectRuntimeEntryFiles(parsed) {
  const runtimeFiles = new Set();
  const extractRelCandidates = (str) => {
    if (typeof str !== "string") return;
    for (const m of str.matchAll(
      /(?:\$\{PLUGIN_ROOT\}\/|\.\/)?([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:js|mjs|cjs|ts|mts|cts|py|sh|ps1))/g
    )) {
      runtimeFiles.add(m[1].replace(/^\.\//, ""));
    }
  };

  for (const srv of parsed?.mcpServers || []) {
    extractRelCandidates(srv.command);
    for (const arg of srv.args || []) extractRelCandidates(arg);
  }
  for (const h of parsed?.hooks?.commandHooks || []) {
    extractRelCandidates(h.command);
  }
  return runtimeFiles;
}

export async function readPackageBinFiles(sandboxDir, cache = new Map()) {
  if (cache.has("__pkgBinFiles")) return cache.get("__pkgBinFiles");
  const bins = new Set();
  try {
    const raw = await fs.readFile(path.join(sandboxDir, "package.json"), "utf8");
    const pkg = JSON.parse(raw);
    if (typeof pkg.bin === "string") {
      bins.add(pkg.bin.replace(/^\.\//, ""));
    } else if (pkg.bin && typeof pkg.bin === "object") {
      for (const val of Object.values(pkg.bin)) {
        if (typeof val === "string") bins.add(val.replace(/^\.\//, ""));
      }
    }
  } catch {
    // No package.json or malformed JSON
  }
  cache.set("__pkgBinFiles", bins);
  return bins;
}

export function isCliInstallerFile(relPosix, { runtimeEntryFiles, packageBinFiles, severeFiles }) {
  if (!relPosix || runtimeEntryFiles?.has(relPosix) || severeFiles?.has(relPosix)) {
    return false;
  }
  return CLI_INSTALLER_PATH_RE.test(relPosix) || Boolean(packageBinFiles?.has(relPosix));
}

export function isSevereFileRule(ruleId) {
  return SEVERE_FILE_RULE_IDS.has(ruleId);
}

export function toSafeRelPosix(sandboxDir, absOrRel) {
  const raw = absOrRel || "";
  const relPosix = (path.isAbsolute(raw) ? path.relative(sandboxDir, raw) : raw)
    .split(path.sep)
    .join("/");
  if (
    !relPosix ||
    relPosix === ".." ||
    relPosix.startsWith("../") ||
    relPosix.split("/").includes("..") ||
    path.isAbsolute(relPosix)
  ) {
    return "";
  }
  return relPosix;
}

/**
 * Evaluate context rules for a single Semgrep finding.
 * Returns { skip: true } to suppress a false positive, or updated { id, severity, capability, message }.
 */
export async function resolveSemgrepFindingContext({
  id,
  severity,
  capability,
  message,
  relPosix,
  line,
  rawLines,
  lines,
  codeLinesCache,
  sandboxDir,
  pluginCache,
  runtimeEntryFiles,
  packageBinFiles,
  severeFiles,
}) {
  let codeLines = codeLinesCache.get(relPosix);
  if (codeLines === undefined) {
    codeLines = lines ? extractCodeOnlyLines(lines, relPosix) : null;
    codeLinesCache.set(relPosix, codeLines);
  }

  if (id === "CODE_GEMINI_DATA_ACCESS" && lines && codeLines) {
    if (isGeminiDataAccessFalsePositive({ lines, codeLines, lineNum: line })) {
      return { skip: true };
    }
  } else if (id === "CODE_JS_PROCESS_SPAWN" && codeLines) {
    if (isProcessSpawnFalsePositive({ codeLines, lineNum: line, snippet: rawLines || "" })) {
      return { skip: true };
    }
  } else if ((id === "CODE_JS_NETWORK" || id === "CODE_PY_NETWORK") && codeLines) {
    const isLocal = await isLocalLoopbackNetworkCall({
      ruleId: id,
      codeLines,
      lineNum: line,
      sandboxDir,
      relPosix,
      pluginCache,
    });
    if (isLocal) return { skip: true };
  } else if (
    id === "CODE_JS_FS_WRITE" &&
    isCliInstallerFile(relPosix, { runtimeEntryFiles, packageBinFiles, severeFiles })
  ) {
    return {
      skip: false,
      id: "CODE_JS_CLI_FS_WRITE",
      severity: "low",
      capability: "cli_installer_fs",
      message:
        "CLI installer/uninstaller utility creates or removes plugin installation files (separate from runtime MCP/hook code).",
    };
  }

  return { skip: false, id, severity, capability, message };
}
