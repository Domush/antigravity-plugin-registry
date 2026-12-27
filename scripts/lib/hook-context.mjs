// ---------------------------------------------------------------------------
// Local Script Hook Detection (Split HOOK_LOCAL_SCRIPT vs HOOK_SHELL_COMMAND)
// ---------------------------------------------------------------------------
const SHELL_META_RE = /[|;&`<>%]|\$\(|[\r\n\u2028\u2029]/;
const URL_RE = /https?:\/\//i;
const LOCAL_HOOK_INTERPRETERS = new Set([
  "node",
  "python",
  "python3",
  "pwsh",
  "powershell",
  "bash",
  "sh",
  "deno",
  "bun",
]);
const DISALLOWED_HOOK_TOKENS = new Set([
  "npx",
  "uvx",
  "pnpx",
  "bunx",
  "pipx",
  "curl",
  "wget",
  "iex",
  "invoke-expression",
  "-c",
  "-e",
  "--eval",
  "-p",
  "--print",
  "/c",
  "-command",
  "-encodedcommand",
  "-enc",
]);
const LOCAL_SCRIPT_EXT_RE = /\.(?:js|mjs|cjs|ts|mts|cts|py|sh|bash|ps1|psm1)$/i;
const KNOWN_EXECUTION_POLICIES = new Set([
  "bypass",
  "remotesigned",
  "unrestricted",
  "allsigned",
  "default",
]);
const SCOPED_ALLOW_FLAG_RE = /^--allow-(?:read|write|env|hrtime)(?:=.*)?$/;

export function splitCommandTokens(command) {
  const tokens = [];
  let i = 0;
  const s = command.trim();
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i += 1;
    if (i >= s.length) break;
    let tok = "";
    let quote = null;
    while (i < s.length && (quote || !/\s/.test(s[i]))) {
      const ch = s[i];
      if (quote) {
        if (ch === quote) quote = null;
        else tok += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else {
        tok += ch;
      }
      i += 1;
    }
    if (quote) return null; // unbalanced quote → treat as shell command
    if (tok) tokens.push(tok);
  }
  return tokens;
}

function isRepoLocalScriptPath(rawTarget) {
  if (!rawTarget || rawTarget.startsWith("-")) return false;
  const normalized = rawTarget.replaceAll("\\", "/");
  if (!LOCAL_SCRIPT_EXT_RE.test(normalized)) return false;

  let relPart = normalized;
  if (normalized.startsWith("${PLUGIN_ROOT}/")) {
    relPart = normalized.slice("${PLUGIN_ROOT}/".length);
  } else if (normalized.startsWith("$PLUGIN_ROOT/")) {
    relPart = normalized.slice("$PLUGIN_ROOT/".length);
  } else if (normalized.startsWith("./")) {
    relPart = normalized.slice(2);
  } else if (
    normalized.startsWith("/") ||
    normalized.startsWith("~") ||
    /^[A-Za-z]:\//.test(normalized) ||
    normalized.startsWith("$")
  ) {
    return false;
  }

  if (!relPart || relPart.includes("\0") || /[%:$\u2028\u2029]/.test(relPart)) {
    return false;
  }
  const segments = relPart.split("/");
  if (segments.some((seg) => seg === ".." || seg.length === 0)) return false;
  return true;
}

/**
 * Return true when a lifecycle hook command directly invokes a repository-local
 * script via a known interpreter with no shell metacharacters, command strings,
 * or unpinned remote runners.
 */
export function isLocalScriptHook(command) {
  if (typeof command !== "string") return false;
  const trimmed = command.trim();
  if (
    !trimmed ||
    trimmed.includes("\0") ||
    SHELL_META_RE.test(trimmed) ||
    URL_RE.test(trimmed)
  ) {
    return false;
  }
  const tokens = splitCommandTokens(trimmed);
  if (!tokens || tokens.length < 2) return false;

  const rawCmd = tokens[0];
  if (rawCmd.includes("/") || rawCmd.includes("\\")) return false;
  const interpreter = rawCmd.toLowerCase().replace(/\.exe$/, "");
  if (!LOCAL_HOOK_INTERPRETERS.has(interpreter)) return false;

  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (DISALLOWED_HOOK_TOKENS.has(tok.toLowerCase())) return false;
    const withoutPluginRoot = tok.replace(/^(?:\$\{PLUGIN_ROOT\}|\$PLUGIN_ROOT)\//, "");
    if (tok.includes("\0") || /[%\u2028\u2029]/.test(tok) || withoutPluginRoot.includes("$")) {
      return false;
    }
  }

  let idx = 1;
  while (idx < tokens.length) {
    const tok = tokens[idx];
    const lower = tok.toLowerCase();
    if (
      (interpreter === "pwsh" || interpreter === "powershell") &&
      lower === "-executionpolicy" &&
      idx + 1 < tokens.length &&
      KNOWN_EXECUTION_POLICIES.has(tokens[idx + 1].toLowerCase())
    ) {
      idx += 2;
      continue;
    }
    if (
      (interpreter === "pwsh" || interpreter === "powershell") &&
      (lower === "-noprofile" || lower === "-noninteractive" || lower === "-nologo" || lower === "-file")
    ) {
      idx += 1;
      continue;
    }
    if (
      (interpreter === "python" || interpreter === "python3") &&
      /^-[uBSEsO]{1,2}$/.test(tok)
    ) {
      idx += 1;
      continue;
    }
    if (interpreter === "deno" && idx === 1 && lower === "run") {
      idx += 1;
      continue;
    }
    if (
      (interpreter === "deno" || interpreter === "bun" || interpreter === "node") &&
      (lower === "--no-warnings" ||
        lower === "--experimental-modules" ||
        lower === "--quiet" ||
        lower === "-q" ||
        lower === "--no-prompt" ||
        SCOPED_ALLOW_FLAG_RE.test(lower))
    ) {
      idx += 1;
      continue;
    }
    return isRepoLocalScriptPath(tok);
  }
  return false;
}
