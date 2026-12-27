// ---------------------------------------------------------------------------
// Capability & Risk Tier Labels and Tooltips
// ---------------------------------------------------------------------------
export const CAPABILITY_LABELS = {
  runs_shell_hooks: "Shell Lifecycle Hooks",
  runs_local_hooks: "Local Script Hooks",
  runs_prompt_hooks: "Prompt Lifecycle Hooks",
  unpinned_remote_runtime: "Unpinned Remote Package (npx/uvx)",
  prompt_injection_suspect: "Suspicious Prompt Directives",
  credential_access: "Accesses Credential Paths",
  process_spawn: "Spawns OS Processes",
  dynamic_code_exec: "Dynamic Code Execution",
  mcp_local_exec: "Local Executable (stdio MCP)",
  network_external_mcp: "Remote External MCP",
  network_outbound: "Outbound Network Calls",
  telemetry_tracking: "Telemetry / Analytics Tracking",
  fs_write_workspace: "Writes Workspace Files",
  cli_installer_fs: "CLI Installer Setup",
  fs_read_workspace: "Reads Workspace Files",
  fs_outside_workspace: "Reads Outside Workspace",
  accesses_gemini_dir: "Reads ~/.gemini Data",
  contains_minified: "Minified / Obfuscated Code",
  prompt_mentions_shell: "Prompt Requests Shell Commands",
  prompt_rules_only: "Prompt / Rules Only",
};

export const CAPABILITY_TOOLTIPS = {
  runs_shell_hooks: "Executes shell commands during Antigravity lifecycle hooks (hooks.json).",
  runs_local_hooks: "Directly invokes a repository-local script file during Antigravity lifecycle hooks (hooks.json), with no inline shell pipeline or remote runner.",
  runs_prompt_hooks: "Runs prompt evaluation hooks on lifecycle events.",
  unpinned_remote_runtime: "Invokes an unpinned remote package runner (npx/uvx/pipx/deno), bypassing commit SHA pinning.",
  prompt_injection_suspect: "Contains hidden Unicode, HTML comment directives, or guardrail-override phrasing.",
  credential_access: "References sensitive credential, token, or private key paths (~/.ssh, ~/.aws, ~/.gemini auth files).",
  process_spawn: "Spawns external OS child processes from plugin code.",
  dynamic_code_exec: "Evaluates runtime-constructed code via eval, new Function, vm, or exec.",
  mcp_local_exec: "Runs a local stdio MCP server executable on your machine.",
  network_external_mcp: "Connects to a remote HTTP/SSE MCP server endpoint.",
  network_outbound: "Makes outbound HTTP/network requests from plugin code.",
  telemetry_tracking: "Connects to third-party analytics, telemetry, or tracking endpoints (e.g., Google Analytics, Mixpanel, PostHog, Segment) or uses sendBeacon().",
  fs_write_workspace: "Writes, modifies, or deletes files on the local filesystem.",
  cli_installer_fs: "Installs, updates, or removes plugin files via a standalone CLI utility (not runtime MCP/hook code).",
  fs_read_workspace: "Reads files within the active workspace.",
  fs_outside_workspace: "Reads filesystem paths outside the active workspace.",
  accesses_gemini_dir: "Reads or writes Antigravity plugin data, settings, or telemetry under ~/.gemini/.",
  contains_minified: "Contains minified, bundled, or densely escaped code harder to audit statically.",
  prompt_mentions_shell: "Prompts guide the agent to execute local shell commands or scripts.",
  prompt_rules_only: "Pure Markdown prompts, skills, or rules with no executable code or hooks.",
};

export const RISK_TOOLTIPS = {
  low: "Low risk: prompt/rules or benign metadata only, with zero high-severity findings. Click to view audit.",
  elevated: "Elevated risk: executes local/remote tools, runs local script hooks, spawns processes, or has medium/high findings. Click to view audit.",
  high: "High risk: runs shell hooks, accesses credentials, uses unpinned packages, or has critical findings. Click to view audit.",
  unverified: "Unverified: security audit data is incomplete or unavailable for this release. Click to view audit.",
};

export function capLabel(key) {
  const safeKey = String(key ?? "");
  return CAPABILITY_LABELS[safeKey] || safeKey.replaceAll("_", " ");
}

export function capTooltip(key) {
  return CAPABILITY_TOOLTIPS[key] || capLabel(key);
}

export function riskTooltip(risk) {
  return RISK_TOOLTIPS[risk] || RISK_TOOLTIPS.unverified;
}
