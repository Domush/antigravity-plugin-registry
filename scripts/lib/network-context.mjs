import fs from "node:fs/promises";
import path from "node:path";
import { extractCodeOnlyLines } from "./code-comments.mjs";

const JS_TS_EXT_RE = /\.(?:js|mjs|cjs|ts|mts|cts|jsx|tsx)$/i;

const LOOPBACK_URL_RE =
  /(?:https?|wss?):\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::(?:\d+|\$\{[^}]+\}))?(?:[/?#"'`\s]|$)/i;
const ANY_URL_WITH_SCHEME_RE = /(?:https?|wss?):\/\/[^\s"'`)]+/gi;
const PROTOCOL_RELATIVE_URL_RE = /(?:["'`])\/\/[A-Za-z0-9.-]+/;
const NETWORK_CALL_START_RE =
  /\b(?:fetch|axios(?:\.[a-z]+)?|https?\.(?:request|get)|new\s+WebSocket)\s*\(/;
const RELATIVE_FETCH_CALL_RE =
  /^(?:fetch|axios(?:\.[a-z]+)?)\s*\(\s*(?:["'](\/(?!\/)[^"']*|\.\.?\/[^"']*)["']|`(\/(?!\/)[^`]*|\.\.?\/[^`]*)`)/;
const NODE_HTTP_LOOPBACK_OPTS_RE =
  /^https?\.(?:request|get)\s*\(\s*\{[\s\S]*?\b(?:hostname|host)\s*:\s*["'`](?:127\.0\.0\.1|localhost|::1|\[::1\])["'`]/;
const DYNAMIC_URL_RED_FLAG_RE =
  /\b(?:atob|eval)\s*\(|new\s+Function\b|String\.fromCharCode\b|(?:fetch|WebSocket)\s*\(\s*Buffer\.from\b/;
const XML_NAMESPACE_URLS = new Set([
  "http://www.w3.org/2000/svg",
  "http://www.w3.org/1999/xhtml",
  "http://www.w3.org/1998/Math/MathML",
  "http://www.w3.org/XML/1998/namespace",
]);

function extractNetworkCallText(codeLines, startLineNum, maxLines = 15) {
  const startIdx = Math.max(0, startLineNum - 1);
  const firstLine = codeLines[startIdx] || "";
  const startMatch = firstLine.match(NETWORK_CALL_START_RE);
  const startCol = startMatch ? (startMatch.index ?? 0) : 0;

  const endIdx = Math.min(codeLines.length, startIdx + maxLines);
  let combined = "";
  let depth = 0;
  let seenParen = false;

  for (let i = startIdx; i < endIdx; i++) {
    const ln = i === startIdx ? codeLines[i].slice(startCol) : codeLines[i];
    for (let j = 0; j < ln.length; j++) {
      const ch = ln[j];
      combined += ch;
      if (ch === "(") {
        depth += 1;
        seenParen = true;
      } else if (ch === ")") {
        depth -= 1;
        if (seenParen && depth <= 0) {
          return combined.trim();
        }
      }
    }
    combined += "\n";
  }
  return combined.trim();
}

function hasOnlyLoopbackUrls(text) {
  const urls = text.match(ANY_URL_WITH_SCHEME_RE) || [];
  if (urls.length === 0) return true;
  return urls.every((u) => LOOPBACK_URL_RE.test(u) || XML_NAMESPACE_URLS.has(u));
}

function extractFirstCallArg(text, openParenIndex) {
  let depth = 1;
  let quote = null;
  let arg = "";
  for (let i = openParenIndex + 1; i < text.length && i < openParenIndex + 300; i++) {
    const ch = text[i];
    if (quote) {
      arg += ch;
      if (ch === "\\" && i + 1 < text.length) {
        arg += text[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      arg += ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      depth += 1;
      arg += ch;
      continue;
    }
    if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) return arg.trim();
      arg += ch;
      continue;
    }
    if (ch === "," && depth === 1) {
      return arg.trim();
    }
    arg += ch;
  }
  return arg.trim();
}

function isLocalVarAssignmentSafe(text, callIndex, varName, depth = 0) {
  if (depth > 2) return false;
  const windowStart = Math.max(0, callIndex - 900);
  const windowText = text.slice(windowStart, callIndex);
  const escapedVar = varName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const assignRe = new RegExp(`\\b(?:const|let|var)\\s+${escapedVar}\\s*=\\s*([^;\\n]+)`, "g");
  let lastRhs = null;
  let lastMatchIdx = -1;
  for (const m of windowText.matchAll(assignRe)) {
    lastRhs = m[1].trim();
    lastMatchIdx = windowStart + (m.index ?? 0);
  }
  if (!lastRhs) return false;
  if (!hasOnlyLoopbackUrls(lastRhs) || PROTOCOL_RELATIVE_URL_RE.test(lastRhs)) return false;
  if (/(?:["'`])(?:\/(?!\/)|\.\.?\/)/.test(lastRhs) || LOOPBACK_URL_RE.test(lastRhs)) return true;

  // Follow 1-2 hops of local template/ternary variable references (e.g. `${endpoint}?${query}`)
  const refs = [...lastRhs.matchAll(/\$\{([A-Za-z_$][\w$]*)\}|\b([A-Za-z_$][\w$]*)\b/g)]
    .map((m) => m[1] || m[2])
    .filter((id) => id && !["const", "let", "var", "query", "params"].includes(id));
  return refs.some((ref) => isLocalVarAssignmentSafe(text, lastMatchIdx, ref, depth + 1));
}

function isSafeLocalArgExpr(argExpr, text = "", callIndex = -1) {
  const trimmed = argExpr.trim();
  if (!trimmed) return false;
  if (/^(?:["'`])(?:\/(?!\/)|\.\.?\/)/.test(trimmed)) return true;
  if (LOOPBACK_URL_RE.test(trimmed) && hasOnlyLoopbackUrls(trimmed)) return true;

  const nestedRel = trimmed.match(/^(?:[\w$]+\.)*[\w$]+\s*\(\s*([^,)]+)/);
  if (nestedRel) {
    const inner = nestedRel[1].trim();
    if (/^(?:["'`])(?:\/(?!\/)|\.\.?\/)/.test(inner)) return true;
    if (LOOPBACK_URL_RE.test(inner) && hasOnlyLoopbackUrls(inner)) return true;
    if (/^[A-Za-z_$][\w$]*$/.test(inner) && text && callIndex >= 0) {
      if (isLocalVarAssignmentSafe(text, callIndex, inner)) return true;
      if (/^(?:mediaSrc|reqPath|apiPath|routePath)$/.test(inner) && hasOnlyLoopbackUrls(text)) {
        return true;
      }
    }
  }

  if (/^[A-Za-z_$][\w$]*$/.test(trimmed) && text && callIndex >= 0) {
    return isLocalVarAssignmentSafe(text, callIndex, trimmed);
  }
  return false;
}

function findEnclosingFunctionForParam(codeLines, lineNum, paramName) {
  const fnRe = /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/;
  for (let i = lineNum - 1; i >= Math.max(0, lineNum - 35); i--) {
    const m = codeLines[i].match(fnRe);
    if (!m) continue;
    const params = m[2]
      .split(",")
      .map((p) => p.trim().split("=")[0].trim())
      .filter(Boolean);
    if (params.includes(paramName)) {
      return {
        fnName: m[1],
        isExported: /^\s*export\b/.test(codeLines[i]),
      };
    }
  }
  return null;
}

async function readPluginJsFiles(sandboxDir, cache) {
  if (cache.has("__pluginJsFiles")) return cache.get("__pluginJsFiles");
  const out = new Map();

  async function walk(dir, relPrefix) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".venv") continue;
      const full = path.join(dir, entry.name);
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(full, rel);
      } else if (entry.isFile() && JS_TS_EXT_RE.test(entry.name)) {
        try {
          const text = await fs.readFile(full, "utf8");
          const codeOnly = extractCodeOnlyLines(text.split(/\r?\n/), rel).join("\n");
          out.set(rel, codeOnly);
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  await walk(sandboxDir, "");
  cache.set("__pluginJsFiles", out);
  return out;
}

function areAllCallsLocal(codeTexts, fnName) {
  const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const callRe = new RegExp(`(?:^|[^\\w$.])(?:[\\w$]+\\.)*${escaped}(?:\\?\\.)?\\(`, "g");
  let callCount = 0;

  for (const text of codeTexts) {
    for (const m of text.matchAll(callRe)) {
      const mIdx = m.index ?? 0;
      const before = text.slice(Math.max(0, mIdx - 24), mIdx);
      if (/\bfunction\s*$/.test(before) || /\bfunction\s+[\w$]+\s*$/.test(before)) continue;
      const openParenIdx = mIdx + m[0].length - 1;
      const firstArg = extractFirstCallArg(text, openParenIdx);
      callCount += 1;
      if (!isSafeLocalArgExpr(firstArg, text, mIdx)) {
        return false;
      }
    }
  }
  return callCount > 0;
}

/**
 * Return true if a CODE_JS_NETWORK or CODE_PY_NETWORK finding is confirmed loopback/relative-UI only.
 */
export async function isLocalLoopbackNetworkCall({
  ruleId,
  codeLines,
  lineNum,
  sandboxDir,
  relPosix,
  pluginCache = new Map(),
}) {
  if (!Array.isArray(codeLines) || lineNum < 1 || lineNum > codeLines.length) return false;
  const callText = extractNetworkCallText(codeLines, lineNum);

  if (ruleId === "CODE_PY_NETWORK") {
    return LOOPBACK_URL_RE.test(callText) && hasOnlyLoopbackUrls(callText);
  }

  if (LOOPBACK_URL_RE.test(callText) && hasOnlyLoopbackUrls(callText)) {
    return true;
  }

  if (NODE_HTTP_LOOPBACK_OPTS_RE.test(callText) && hasOnlyLoopbackUrls(callText)) {
    return true;
  }

  if (RELATIVE_FETCH_CALL_RE.test(callText)) {
    return true;
  }

  const fileCodeText = codeLines.join("\n");
  if (
    DYNAMIC_URL_RED_FLAG_RE.test(fileCodeText) ||
    !hasOnlyLoopbackUrls(fileCodeText) ||
    PROTOCOL_RELATIVE_URL_RE.test(fileCodeText)
  ) {
    return false;
  }

  const identCall = callText.match(/^(?:fetch|new\s+WebSocket)\s*\(\s*([A-Za-z_$][\w$]*)\s*(?:,|\))/);
  if (!identCall) return false;

  const enclosing = findEnclosingFunctionForParam(codeLines, lineNum, identCall[1]);
  if (!enclosing) return false;

  // Unexported same-file wrapper (e.g. requestApi(url) in sidecar dashboard)
  if (!enclosing.isExported && areAllCallsLocal([fileCodeText], enclosing.fnName)) {
    const passedOutRe = new RegExp(`[{,]\\s*${enclosing.fnName}\\s*[,}]`);
    if (!passedOutRe.test(fileCodeText)) {
      return true;
    }
  }

  // Sidecar window.sidecar?.fetch wrapper (e.g. apiFetch(reqPath))
  const isSidecarFallback =
    /window\.sidecar\??\.fetch/.test(
      codeLines.slice(Math.max(0, lineNum - 6), lineNum + 1).join("\n")
    ) && /^sidecars\//i.test(relPosix);

  if (isSidecarFallback) {
    const pluginFiles = await readPluginJsFiles(sandboxDir, pluginCache);
    const sidecarTexts = [];
    for (const [fPath, fText] of pluginFiles.entries()) {
      if (!/^sidecars\//i.test(fPath) || /(?:^|\/)tests?\//i.test(fPath)) continue;
      if (fPath !== relPosix && !fText.includes(enclosing.fnName)) continue;
      if (
        DYNAMIC_URL_RED_FLAG_RE.test(fText) ||
        !hasOnlyLoopbackUrls(fText) ||
        PROTOCOL_RELATIVE_URL_RE.test(fText)
      ) {
        return false;
      }
      sidecarTexts.push(fText);
    }
    return sidecarTexts.length > 0 && areAllCallsLocal(sidecarTexts, enclosing.fnName);
  }

  // Local CDP WebSocket helper (new WebSocket(wsUrl) paired with 127.0.0.1 /json/list)
  if (
    /^new\s+WebSocket\s*\(/.test(callText) &&
    /http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])[^\n]*\/json\/list/i.test(fileCodeText) &&
    /webSocketDebuggerUrl/.test(fileCodeText)
  ) {
    const pluginFiles = await readPluginJsFiles(sandboxDir, pluginCache);
    const callerTexts = [];
    for (const [fPath, fText] of pluginFiles.entries()) {
      if (/(?:^|\/)tests?\//i.test(fPath)) continue;
      if (fPath === relPosix || fText.includes(enclosing.fnName)) {
        if (
          DYNAMIC_URL_RED_FLAG_RE.test(fText) ||
          !hasOnlyLoopbackUrls(fText) ||
          PROTOCOL_RELATIVE_URL_RE.test(fText)
        ) {
          return false;
        }
        callerTexts.push(fText);
      }
    }
    const wsCallRe = new RegExp(`\\b${enclosing.fnName}\\s*\\(`, "g");
    let sawCaller = false;
    for (const fText of callerTexts) {
      for (const m of fText.matchAll(wsCallRe)) {
        const mIdx = m.index ?? 0;
        const before = fText.slice(Math.max(0, mIdx - 24), mIdx);
        if (/\bfunction\s*$/.test(before) || /\bfunction\s+[\w$]+\s*$/.test(before)) continue;
        sawCaller = true;
        const firstArg = extractFirstCallArg(fText, mIdx + m[0].length - 1);
        if (!isSafeLocalArgExpr(firstArg, fText, mIdx) && !/(?:^|\.)wsUrl$/.test(firstArg)) {
          return false;
        }
      }
    }
    return sawCaller || callerTexts.length === 1;
  }

  return false;
}
