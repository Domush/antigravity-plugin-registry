const JS_CALL_SOURCE = String.raw`\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync|fork|Bun\.spawn(?:Sync)?|Deno\.Command)\s*\(`;
const JS_SHELL_ALWAYS_HIGH_RE = /\b(?:exec|execSync)\s*\(/;
const JS_ARG_ARRAY_CALL_RE = /\b(?:execFile|execFileSync|spawn|spawnSync|fork|Bun\.spawn(?:Sync)?|Deno\.Command)\s*\(/;
const PY_CALL_SOURCE = String.raw`\b(?:os\.(?:system|popen)|subprocess\.(?:run|Popen|call|check_output|check_call))\s*\(`;
const PY_SHELL_ALWAYS_HIGH_RE = /\bos\.(?:system|popen)\s*\(/;
const PY_ARG_ARRAY_CALL_RE = /\bsubprocess\.(?:run|Popen|call|check_output|check_call)\s*\(/;
const CHILD_PROCESS_METHODS = new Set(["exec", "execSync", "execFile", "execFileSync", "spawn", "spawnSync", "fork"]);
const JS_REGEX_PREFIX_CHARS = new Set(["", "(", "[", "{", ",", ";", ":", "=", "!", "&", "|", "?", "+", "-", "*", "%", "^", "~", "<", ">"]);
const JS_REGEX_PREFIX_KEYWORDS = new Set([
  "return", "throw", "case", "in", "instanceof", "of", "typeof", "void",
  "delete", "new", "yield", "await", "else", "do",
]);

function isIdentChar(ch) {
  return Boolean(ch) && /[A-Za-z0-9_$]/.test(ch);
}

function readTrailingWord(text, endIdx) {
  let start = endIdx;
  while (start > 0 && isIdentChar(text[start - 1])) start -= 1;
  return text.slice(start, endIdx);
}

function canStartJsRegex(prevSigChar, prevWord) {
  return JS_REGEX_PREFIX_CHARS.has(prevSigChar) || JS_REGEX_PREFIX_KEYWORDS.has(prevWord);
}

/**
 * Scan JS or Python source text in linear time, masking string/regex/comment interiors
 * with spaces while preserving character offsets and newlines. Returns `{ masked, balanced }`.
 */
function scanMaskedSource(text, { language = "js" } = {}) {
  const src = String(text ?? "");
  const isPy = language === "py";
  const out = [];
  const templateBraceStack = [];
  let i = 0;
  let mode = "code"; // code | quote | triple | template | regex | line_comment | block_comment
  let quote = "";
  let inRegexClass = false;
  let balanced = true;
  let prevSigChar = "";
  let prevWord = "";

  const maskChar = (ch) => out.push(ch === "\n" ? "\n" : " ");
  const resetCode = (sigChar) => {
    mode = "code";
    quote = "";
    inRegexClass = false;
    prevSigChar = sigChar;
    prevWord = "";
  };

  while (i < src.length) {
    const ch = src[i];
    const next = i + 1 < src.length ? src[i + 1] : "";

    if (mode === "line_comment") {
      if (ch === "\n") { out.push("\n"); mode = "code"; } else { out.push(" "); }
      i += 1;
      continue;
    }
    if (mode === "block_comment") {
      if (ch === "*" && next === "/") { out.push("  "); i += 2; mode = "code"; }
      else { maskChar(ch); i += 1; }
      continue;
    }
    if (mode === "quote" || mode === "triple" || mode === "template" || mode === "regex") {
      if (ch === "\\" && i + 1 < src.length) {
        if (mode === "regex" && next === "\n") balanced = false;
        maskChar(ch); maskChar(next); i += 2;
        continue;
      }
      if (mode === "triple") {
        if (ch === quote && next === quote && src[i + 2] === quote) {
          out.push(quote, quote, quote); i += 3; resetCode('"');
        } else { maskChar(ch); i += 1; }
        continue;
      }
      if (mode === "quote") {
        if (ch === quote) { out.push(ch); i += 1; resetCode(quote); }
        else if (ch === "\n") { balanced = false; out.push("\n"); i += 1; resetCode(""); }
        else { maskChar(ch); i += 1; }
        continue;
      }
      if (mode === "template") {
        if (ch === "$" && next === "{") {
          out.push("${"); templateBraceStack.push(0); i += 2; resetCode("{");
        } else if (ch === "`") {
          out.push("`"); i += 1; resetCode("`");
        } else { maskChar(ch); i += 1; }
        continue;
      }
      // mode === "regex"
      if (ch === "\n") { balanced = false; out.push("\n"); i += 1; resetCode(""); }
      else if (ch === "[") { inRegexClass = true; out.push(" "); i += 1; }
      else if (ch === "]") { inRegexClass = false; out.push(" "); i += 1; }
      else if (ch === "/" && !inRegexClass) { out.push("/"); i += 1; resetCode("/"); }
      else { out.push(" "); i += 1; }
      continue;
    }

    // mode === "code"
    if (isPy) {
      if (ch === "#") { out.push(" "); mode = "line_comment"; i += 1; continue; }
      if ((ch === '"' || ch === "'") && next === ch && src[i + 2] === ch) {
        quote = ch; mode = "triple"; out.push(ch, ch, ch); i += 3; continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch; mode = "quote"; out.push(ch); i += 1; continue;
      }
    } else {
      if (ch === "/" && next === "/") { out.push("  "); mode = "line_comment"; i += 2; continue; }
      if (ch === "/" && next === "*") { out.push("  "); mode = "block_comment"; i += 2; continue; }
      if (ch === "`") { mode = "template"; out.push("`"); i += 1; continue; }
      if (ch === '"' || ch === "'") { quote = ch; mode = "quote"; out.push(ch); i += 1; continue; }
      if (ch === "/" && canStartJsRegex(prevSigChar, prevWord)) {
        mode = "regex"; inRegexClass = false; out.push("/"); i += 1; continue;
      }
      if (ch === "{" && templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1] += 1;
      } else if (ch === "}" && templateBraceStack.length > 0) {
        if (templateBraceStack[templateBraceStack.length - 1] === 0) {
          templateBraceStack.pop(); out.push("}"); mode = "template"; i += 1; continue;
        }
        templateBraceStack[templateBraceStack.length - 1] -= 1;
      }
    }

    out.push(ch);
    if (!/\s/.test(ch)) {
      prevWord = isIdentChar(ch) ? readTrailingWord(src, i + 1) : "";
      prevSigChar = ch;
    }
    i += 1;
  }

  if ((mode !== "code" && mode !== "line_comment") || templateBraceStack.length > 0) {
    balanced = false;
  }
  return { masked: out.join(""), balanced };
}

/**
 * Mask quoted string literals (and JS regex/template/comment interiors) with spaces
 * while preserving offsets and newlines.
 */
export function maskQuotedStrings(text, options = {}) {
  return scanMaskedSource(text, options).masked;
}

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
      const alias = part.trim().match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
      if (alias && CHILD_PROCESS_METHODS.has(alias[1])) functions.add(alias[2] || alias[1]);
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
      const alias = part.trim().match(/^([A-Za-z_$][\w$]*)(?:\s*:\s*([A-Za-z_$][\w$]*))?$/);
      if (alias && CHILD_PROCESS_METHODS.has(alias[1])) functions.add(alias[2] || alias[1]);
    }
  }
  if (/(?:require|import)\s*\(\s*["'](?:node:)?child_process["']\s*\)/.test(codeText)) {
    hasChildProcess = true;
  }
  return { hasChildProcess, namespaces, functions };
}

function hasValidChildProcessCall(text, bindings) {
  if (/\b(?:Bun\.spawn(?:Sync)?|Deno\.Command)\s*\(/.test(text)) return true;
  const memberRe =
    /([A-Za-z_$][\w$.]*)\s*\.\s*(exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\(/g;
  for (const m of text.matchAll(memberRe)) {
    if (bindings.namespaces.has(m[1])) return true;
  }
  if (bindings.functions.size > 0) {
    for (const m of text.matchAll(/(?<!\.)\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (bindings.functions.has(m[1])) return true;
    }
  }
  return false;
}

/**
 * Return true if a CODE_JS_PROCESS_SPAWN match is a non-process .exec()/.spawn() (e.g. RegExp/SQLite).
 */
export function isProcessSpawnFalsePositive({ codeLines, lineNum, col = null, snippet = "" }) {
  if (!Array.isArray(codeLines) || codeLines.length === 0) return false;
  const codeText = codeLines.join("\n");
  const callLine = codeLines[lineNum - 1] || snippet;
  const hasColAnchor = Number.isInteger(col) && col >= 1;
  const targetText = hasColAnchor ? callLine.slice(Math.max(0, col - 1)) : callLine;

  if (/\b(?:Bun\.spawn(?:Sync)?|Deno\.Command)\s*\(/.test(targetText)) return false;

  const bindings = collectChildProcessBindings(codeText);
  if (!bindings.hasChildProcess) return true;

  // Never suppress if a valid child_process binding call exists in the anchored segment/line.
  if (hasValidChildProcessCall(targetText, bindings)) return false;

  if (
    /\.\s*exec\s*\(/.test(targetText) &&
    /\/(?:\\[^\r\n]|[^/\\\r\n])+\/[gimsuvy]*\s*\.\s*exec\s*\(/.test(targetText)
  ) {
    return true;
  }

  return /([A-Za-z_$][\w$.]*)\s*\.\s*(exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\(/.test(targetText);
}

function selectAnchoredMatch(matches, maskedFirstLine, col) {
  if (matches.length === 0) return null;
  if (Number.isInteger(col) && col >= 1) {
    const targetIdx = col - 1;
    const containing = matches.find(
      (m) => m.index <= targetIdx && targetIdx < m.index + m[0].length
    );
    if (containing) return containing;
    const anchoredAfter = matches.filter((m) => {
      if (m.index < targetIdx) return false;
      return /^[\sA-Za-z0-9_$.]*$/.test(maskedFirstLine.slice(targetIdx, m.index));
    });
    return anchoredAfter.length === 1 ? anchoredAfter[0] : null;
  }
  return matches.length === 1 ? matches[0] : null;
}

function extractMaskedCallInfo(
  codeLines,
  lineNum,
  snippet = "",
  maxLookahead = 25,
  { language = "js", col = null, callSource = JS_CALL_SOURCE } = {}
) {
  const startIdx = Math.max(0, (Number(lineNum) || 1) - 1);
  const rawSlice =
    Array.isArray(codeLines) && codeLines.length > 0 && startIdx < codeLines.length
      ? codeLines.slice(startIdx, startIdx + maxLookahead).join("\n")
      : String(snippet || "");
  if (!rawSlice.trim()) return { ok: false, reason: "empty" };

  const { masked, balanced } = scanMaskedSource(rawSlice, { language });
  if (!balanced) return { ok: false, reason: "unbalanced" };

  const nlIdx = masked.indexOf("\n");
  const maskedFirstLine = nlIdx === -1 ? masked : masked.slice(0, nlIdx);
  const matches = [...maskedFirstLine.matchAll(new RegExp(callSource, "g"))].map((m) => ({
    index: m.index ?? 0,
    0: m[0],
  }));

  const selected = selectAnchoredMatch(matches, maskedFirstLine, col);
  if (!selected) return { ok: false, reason: "ambiguous_or_missing_call" };

  const openIdx = masked.indexOf("(", selected.index);
  if (openIdx === -1) return { ok: false, reason: "no_open_paren" };

  let depth = 0;
  for (let i = openIdx; i < masked.length; i += 1) {
    if (masked[i] === "(") depth += 1;
    else if (masked[i] === ")") {
      depth -= 1;
      if (depth === 0) {
        return {
          ok: true,
          maskedExpr: masked.slice(selected.index, i + 1),
          rawExpr: rawSlice.slice(selected.index, i + 1),
          openOffset: openIdx - selected.index,
        };
      }
    }
  }
  return { ok: false, reason: "unclosed_call" };
}

/**
 * Extract a balanced, string-masked call expression starting at lineNum.
 * Returns empty string on unbalanced quotes, ambiguous multi-call lines, or unclosed calls.
 */
export function extractMaskedCallExpr(
  codeLines,
  lineNum,
  snippet = "",
  maxLookahead = 25,
  options = {}
) {
  const info = extractMaskedCallInfo(codeLines, lineNum, snippet, maxLookahead, options);
  return info.ok ? info.maskedExpr : "";
}

function hasUnsafeJsShellOption(argsMasked, argsRaw) {
  if (/\.\.\./.test(argsMasked)) return true;
  if (/\[\s*[^\]]+\s*\]\s*:/.test(argsMasked)) return true;

  for (const m of argsMasked.matchAll(/\bshell\s*:\s*([^,})]+)/g)) {
    if (m[1].trim() !== "false") return true;
  }
  for (const m of argsMasked.matchAll(/(["'`])( *)\1\s*:\s*([^,})]+)/g)) {
    const start = (m.index ?? 0) + 1;
    if (argsRaw.slice(start, start + m[2].length) === "shell" && m[3].trim() !== "false") {
      return true;
    }
  }

  let braceDepth = 0;
  let objStart = -1;
  for (let i = 0; i < argsMasked.length; i += 1) {
    if (argsMasked[i] === "{") {
      if (braceDepth === 0) objStart = i;
      braceDepth += 1;
    } else if (argsMasked[i] === "}" && braceDepth > 0) {
      braceDepth -= 1;
      if (braceDepth === 0 && objStart !== -1) {
        if (/(?:^|[{,])\s*shell\s*(?=[,}=])/m.test(argsMasked.slice(objStart, i + 1))) return true;
        objStart = -1;
      }
    }
  }
  return braceDepth !== 0;
}

/**
 * Classify CODE_JS_PROCESS_SPAWN severity: exec/execSync, non-false/quoted/computed/shorthand
 * `shell`, spreads, unbalanced quotes, or ambiguous/truncated calls stay "high".
 * Arg-array execFile/execFileSync/spawn/spawnSync/fork/Bun.spawn/Deno.Command without shell is "medium".
 */
export function classifyJsProcessSpawnSeverity({ codeLines, lineNum, col = null, snippet = "" }) {
  const info = extractMaskedCallInfo(codeLines, lineNum, snippet, 25, {
    language: "js",
    col,
    callSource: JS_CALL_SOURCE,
  });
  if (!info.ok || !info.maskedExpr.trim()) return "high";
  if (JS_SHELL_ALWAYS_HIGH_RE.test(info.maskedExpr)) return "high";
  if (!JS_ARG_ARRAY_CALL_RE.test(info.maskedExpr)) return "high";

  const argsMasked = info.maskedExpr.slice(info.openOffset + 1, -1);
  const argsRaw = info.rawExpr.slice(info.openOffset + 1, -1);
  return hasUnsafeJsShellOption(argsMasked, argsRaw) ? "high" : "medium";
}

function hasUnsafePyShellOption(argsMasked) {
  if (/\*\*/.test(argsMasked)) return true;
  for (const m of argsMasked.matchAll(/\bshell\s*=\s*([^,)\n]+)/g)) {
    if (m[1].trim() !== "False") return true;
  }
  return false;
}

/**
 * Classify CODE_PY_PROCESS_SPAWN severity: os.system/os.popen, non-False `shell=`,
 * `**kwargs` / `**{"shell": True}`, unbalanced quotes, or ambiguous/truncated calls stay "high".
 * Subprocess arg-list calls without shell=True are "medium".
 */
export function classifyPyProcessSpawnSeverity({ codeLines, lineNum, col = null, snippet = "" }) {
  const info = extractMaskedCallInfo(codeLines, lineNum, snippet, 25, {
    language: "py",
    col,
    callSource: PY_CALL_SOURCE,
  });
  if (!info.ok || !info.maskedExpr.trim()) return "high";
  if (PY_SHELL_ALWAYS_HIGH_RE.test(info.maskedExpr)) return "high";
  if (!PY_ARG_ARRAY_CALL_RE.test(info.maskedExpr)) return "high";

  return hasUnsafePyShellOption(info.maskedExpr.slice(info.openOffset + 1, -1)) ? "high" : "medium";
}
