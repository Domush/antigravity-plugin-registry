# Security Scanner False-Positive Audit: Domush Plugins

**Date:** 2026-12-13  
**Source Data:** `dist/plugins/Domush/*.json` (`securityReport`)

---

## Summary Table

| Plugin | Version | Upstream `riskTier` | Critical | High | Medium | Low | Primary False-Positive Causes |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Community Plugins** (`antigravity-community-marketplace`) | `1.1.1` | `elevated` | `0` | `3` | `39` | `2` | `3/3` `CODE_JS_PROCESS_SPAWN` are `RegExp.exec()`; `CODE_GEMINI_DATA_ACCESS` in CLI help & UI strings |
| **Autonomous Agent Team** (`antigravity-plugin-agent-team`) | `1.0.6` | `high` | `1` | `0` | `1` | `3` | `PROMPT_CREDENTIAL_EXFIL` on `"Never ..."` rule in `rules/AGENTS.md`; `CODE_JS_FS_WRITE` only in `uninstall` CLI |
| **Context Mode** (`antigravity-plugin-context-mode`) | `2.1.1` | `high` | `0` | `14` | `4` | `2` | `11/13` `CODE_JS_PROCESS_SPAWN` are SQLite `this.db.exec(...)`; `CODE_GEMINI_DATA_ACCESS` in CLI help & comments |
| **Next Steps Suggester** (`antigravity-plugin-suggest-next-steps`) | `1.1.3` | `low` | `0` | `0` | `1` | `1` | `CODE_JS_FS_WRITE` only in `uninstall` CLI (`bin/cli.js:52`); `CODE_GEMINI_DATA_ACCESS` in `--help` text |
| **Token Tracker** (`antigravity-plugin-token-tracker`) | `1.4.0` | `elevated` | `0` | `3` | `18` | `3` | `3/3` `CODE_JS_PROCESS_SPAWN` are `RegExp.exec()`; `3/3` `CODE_JS_NETWORK` are loopback `127.0.0.1` / local UI `fetch()` |
| **Video Creation Toolkit** (`antigravity-plugin-video-creation-toolkit`) | `1.0.0` | `high` | `0` | `46` | `54` | `0` | Regex `.exec()` and SQLite `db.exec()` mixed into `CODE_JS_PROCESS_SPAWN`; `127.0.0.1` CDP/UI calls flagged as `CODE_JS_NETWORK` |

---

## Detailed Findings by Scanner Rule

### 1. `CODE_JS_PROCESS_SPAWN` (`high`) Matching `.exec()` on Regexes & SQLite
The scanner flags any `.exec(...)` call rather than restricting matches to `node:child_process` (`exec`, `execSync`, `execFile`, `execFileSync`, `spawn`, `spawnSync`, `fork`):

- **Community Plugins (`3/3` false positives):**
  - `server/lib/semver.mjs:10` — `/^v?(\d+).../.exec(trimmed)`
  - `ui/src/markdown.js:67, 101` — `ATTR_RE.exec(attrSource)`
- **Token Tracker (`3/3` false positives):**
  - `lib/cascade-activity.js:267` — `SKILL_PATH_REGEX.exec(slashPath)`
  - `lib/subagent-tracker.js:117, 148` — `ROOT_ID_PROTO_REGEX.exec(text)`, `SUBAGENT_TYPE_PROTO_REGEX.exec(text)`
- **Context Mode (`11/13` false positives):**
  - `lib/store.js:203, 204, 241, 242, 247, 248, 254, 306, 1118, 1683, 1768` — `this.db.exec(...)` (SQLite)
  - *(Only `lib/executor.js:25, 37` is a real `spawn(...)`.)*
- **Video Creation Toolkit (partial false positives among `42` JS matches):**
  - Regex `.exec()`: `hooks/pre-tool-use.js:116`, `lib/config.js:95`, `lib/render-resolution.js:18`, `lib/research.js:175, 181, 182`, `tools/node/browser_capture.mjs:33`, `tools/node/style_probe.mjs:179, 180, 199`
  - SQLite `db.exec()`: `lib/store-global.js:73-75`, `lib/store-schema.js:61`
  - *(Remaining matches in `lib/doctor-ffmpeg.js`, `tools/node/cdp_client.mjs`, etc. are real FFmpeg/Chrome/Python invocations.)*

### 2. `PROMPT_CREDENTIAL_EXFIL` (`critical`) Matching Defensive Prohibitions
- **Autonomous Agent Team:**
  - `rules/AGENTS.md:51` — `"- Never search for, read, log, export, or pass private keys, API secrets, access tokens, or sensitive user environment variables."`
  - Keyword/heuristic matching ignores leading negation (`Never`, `Do not`, `Forbidden`).

### 3. `CODE_JS_NETWORK` (`medium`) Matching Localhost Loopback & Relative UI `fetch()`
- **Token Tracker (`3/3` local-only):**
  - `injector/status-bar.js:381` — `fetch(\`http://127.0.0.1:${p}/api/...\`)`
  - `lib/ls-rpc.js:120` — `http.request({ hostname: "127.0.0.1", port, ... })`
  - `sidecars/dashboard/app.js:210` — `fetch(url, init)` (local dashboard UI)
- **Video Creation Toolkit (`3/3` JS local-only):**
  - `sidecars/studio/app.js:83` — `fetch(reqPath, ...)` (relative Studio UI route)
  - `tools/node/cdp_client.mjs:51, 266` — `new WebSocket(wsUrl)` & `fetch(\`http://127.0.0.1:${port}/json/list\`)` (local Chrome DevTools Protocol)

### 4. `CODE_JS_FS_WRITE` (`medium`) & `CODE_GEMINI_DATA_ACCESS` (`low`) on CLI Installers / Comments
- **Installer/Uninstaller-Only Writes:**
  - **Autonomous Agent Team** (`bin/cli.js:73`): `fs.rmSync(targetDir, { recursive: true, force: true })` inside `uninstall` CLI command.
  - **Next Steps Suggester** (`bin/cli.js:52`): `fs.rmSync(targetDir, { recursive: true, force: true })` inside `uninstall` CLI command.
- **Comments & `--help` Strings Flagged as `CODE_GEMINI_DATA_ACCESS`:**
  - **Community Plugins** (`server/lib/cli.mjs:214` `--help` text, `ui/src/security-meta.js:36` label string)
  - **Autonomous Agent Team** (`bin/cli.js:34` `--help` text)
  - **Next Steps Suggester** (`bin/cli.js:32` `--help` text)
  - **Context Mode** (`lib/cli.js:224` `--help` text, `lib/platform.js:99` code comment)
  - **Token Tracker** (`bin/cli.js:231` `--help` text, `lib/conversation-tracker.js:3` & `lib/dashboard-prefs.js:4` JSDoc comments)

---

## Recommended Upstream Scanner Improvements (`antigravity-plugin-registry`)
1. **Tighten `CODE_JS_PROCESS_SPAWN` Semgrep rule:** Require receiver/import from `child_process` (`node:child_process`) or `Bun.spawn`/`Deno.Command`, excluding `RegExp.exec(...)` and SQLite `db.exec(...)`.
2. **Add negation-window checks to `PROMPT_CREDENTIAL_EXFIL`:** Skip lines/sentences governed by negative directives (`never`, `do not`, `don't`, `must not`, `prohibited`, `forbidden`).
3. **Separate loopback/local UI calls from outbound `CODE_JS_NETWORK`:** Recognize `127.0.0.1`, `localhost`, `[::1]`, and relative paths as local loopback rather than external network egress.
4. **Distinguish CLI install/uninstall utilities & comments:** Label `bin/cli.js` installer writes separately from runtime plugin code, and strip comments/help strings from `CODE_GEMINI_DATA_ACCESS` path matching.
