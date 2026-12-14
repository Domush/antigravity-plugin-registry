import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { validateAndParsePlugin } from "../scripts/lib/plugin-parser.mjs";
import {
  isLikelyNonEnglish,
  resetTranslationCircuit,
  splitTextIntoChunks,
  translateMarkdown,
  translatePluginContent,
  translateText,
} from "../scripts/lib/translator.mjs";

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "agy-i18n-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function writeFixtureFiles(rootDir, fileMap) {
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

function makeRepo(id = "acme/i18n-plugin") {
  return {
    full_name: id,
    description: "Test plugin",
    html_url: `https://github.com/${id}`,
    topics: ["agy-plugin"],
    owner: { login: "acme", avatar_url: "https://avatars.githubusercontent.com/u/1?v=4", html_url: "https://github.com/acme" },
  };
}

function makeMockTranslateFetch(responder) {
  const calls = [];
  const fetchFn = async (url, init) => {
    const q = new URLSearchParams(init?.body?.toString() || "").get("q") || "";
    calls.push({ url, q });
    const result = await responder(q, calls.length);
    if (result instanceof Error) throw result;
    const status = result.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => result.body,
    };
  };
  return { fetchFn, calls };
}

describe("English README discovery in validateAndParsePlugin", () => {
  it("prefers .antigravity-plugin/README.en.md over .antigravity-plugin/README.md and root README.en.md", async () => {
    await withTempDir(async (dir) => {
      const files = await writeFixtureFiles(dir, {
        ".antigravity-plugin/plugin.json": { name: "demo-plugin", version: "1.0.0" },
        ".antigravity-plugin/README.md": "# 插件说明\n\n这是中文说明文档，包含多个功能介绍。",
        ".antigravity-plugin/README.en.md": "# Plugin Guide\n\nOfficial English plugin documentation.",
        "README.en.md": "# Root English README",
        "rules/default.md": "Follow coding conventions.",
      });

      const parsed = await validateAndParsePlugin(dir, files, makeRepo());
      assert.equal(parsed.valid, true);
      assert.equal(parsed.readmeFile, ".antigravity-plugin/README.en.md");
      assert.match(parsed.readmeMarkdown, /Official English plugin documentation/);
    });
  });

  it("prefers root README.en.md, README_en.md, and README-en.md over non-English README.md", async () => {
    for (const enFile of ["README.en.md", "README_en.md", "README-en.md", "README.en-US.md"]) {
      await withTempDir(async (dir) => {
        const files = await writeFixtureFiles(dir, {
          "plugin.json": { name: "demo-plugin", version: "1.0.0" },
          "README.md": "# 插件文档\n\n这是一个用于演示的中文插件文档。",
          [enFile]: `# English Docs (${enFile})\n\nReady to install.`,
          "rules/default.md": "Always verify output.",
        });

        const parsed = await validateAndParsePlugin(dir, files, makeRepo());
        assert.equal(parsed.valid, true);
        assert.equal(parsed.readmeFile, enFile);
        assert.match(parsed.readmeMarkdown, /Ready to install/);
      });
    }
  });

  it("prefers root README.en.md when .antigravity-plugin/README.md is non-English", async () => {
    await withTempDir(async (dir) => {
      const files = await writeFixtureFiles(dir, {
        "plugin.json": { name: "demo-plugin", version: "1.0.0" },
        ".antigravity-plugin/README.md": "# 日本語ガイド\n\nこのプラグインはテスト用です。",
        "README.en.md": "# English Guide\n\nRoot English fallback.",
        "rules/default.md": "Follow rules.",
      });

      const parsed = await validateAndParsePlugin(dir, files, makeRepo());
      assert.equal(parsed.valid, true);
      assert.equal(parsed.readmeFile, "README.en.md");
      assert.match(parsed.readmeMarkdown, /Root English fallback/);
    });
  });

  it("keeps English .antigravity-plugin/README.md over root README.en.md", async () => {
    await withTempDir(async (dir) => {
      const files = await writeFixtureFiles(dir, {
        "plugin.json": { name: "demo-plugin", version: "1.0.0" },
        ".antigravity-plugin/README.md": "# Sidebar Docs\n\nCurated English pre-install guide for users.",
        "README.en.md": "# Root English README",
        "rules/default.md": "Follow rules.",
      });

      const parsed = await validateAndParsePlugin(dir, files, makeRepo());
      assert.equal(parsed.valid, true);
      assert.equal(parsed.readmeFile, ".antigravity-plugin/README.md");
      assert.match(parsed.readmeMarkdown, /Curated English pre-install guide/);
    });
  });

  it("falls back to docs/README.en.md when root README.md is non-English, and prefers English root README.md otherwise", async () => {
    await withTempDir(async (dir) => {
      const files = await writeFixtureFiles(dir, {
        "plugin.json": { name: "demo-plugin", version: "1.0.0" },
        "README.md": "# Документация\n\nЭто описание плагина на русском языке.",
        "docs/README.en.md": "# Docs English Guide\n\nTranslated documentation under docs.",
        "rules/default.md": "Follow rules.",
      });

      const parsed = await validateAndParsePlugin(dir, files, makeRepo());
      assert.equal(parsed.readmeFile, "docs/README.en.md");
      assert.match(parsed.readmeMarkdown, /Translated documentation under docs/);
    });

    await withTempDir(async (dir) => {
      const files = await writeFixtureFiles(dir, {
        "plugin.json": { name: "demo-plugin", version: "1.0.0" },
        "README.md": "# Main Guide\n\nThis plugin helps organize your workspace files cleanly.",
        "docs/README.en.md": "# Secondary Docs",
        "rules/default.md": "Follow rules.",
      });

      const parsed = await validateAndParsePlugin(dir, files, makeRepo());
      assert.equal(parsed.readmeFile, "README.md");
      assert.match(parsed.readmeMarkdown, /This plugin helps organize/);
    });
  });
});

describe("isLikelyNonEnglish language detection", () => {
  it("detects CJK, Japanese, Korean, Cyrillic, Arabic, and European languages", () => {
    assert.equal(isLikelyNonEnglish("这是一个强大的代码审查插件。"), true);
    assert.equal(isLikelyNonEnglish("ワークフローを自動化するプラグインです。"), true);
    assert.equal(isLikelyNonEnglish("코드 품질을 검사하는 플러그인입니다."), true);
    assert.equal(isLikelyNonEnglish("Инструмент для автоматической проверки кода."), true);
    assert.equal(isLikelyNonEnglish("أداة مساعدة لتحليل الشيفرة البرمجية."), true);
    assert.equal(isLikelyNonEnglish("Una herramienta para revisar código y generar pruebas."), true);
    assert.equal(isLikelyNonEnglish("Un outil pour analyser les fichiers du projet."), true);
    assert.equal(isLikelyNonEnglish("Ein Werkzeug für automatische Prüfungen und Berichte."), true);
  });

  it("ignores English text with emojis, symbols, code blocks, URLs, and isolated loanwords", () => {
    assert.equal(
      isLikelyNonEnglish(
        "# Build Helper 🚀\n\nUse this plugin to inspect builds — fast & clean.\n\n```js\n// 中文注释 inside code only\nconsole.log('你好');\n```\n\nSee https://example.com/café for résumé tips."
      ),
      false
    );
    assert.equal(isLikelyNonEnglish(""), false);
    assert.equal(isLikelyNonEnglish("`npm install foo`"), false);
  });
});

describe("translateText, translateMarkdown & translatePluginContent", () => {
  it("skips network calls when text is already English", async () => {
    const { fetchFn, calls } = makeMockTranslateFetch(async () => ({
      body: [[["unused", "unused"]], null, "en"],
    }));

    const res = await translateText("Installs and verifies Antigravity workflows.", { fetchFn });
    assert.equal(res.translated, false);
    assert.equal(res.text, "Installs and verifies Antigravity workflows.");
    assert.equal(calls.length, 0);
  });

  it("translates Markdown while preserving fenced code blocks, inline code, URLs, and HTML tags", async () => {
    const { fetchFn, calls } = makeMockTranslateFetch(async (q) => {
      const translated = q
        .replace("## 安装指南", "## Installation Guide")
        .replace("运行", "Run")
        .replace("并查看", "and view")
        .replace("文档", "Documentation");
      return { body: [[[translated, q]], null, "zh-CN"] };
    });

    const input = [
      "## 安装指南",
      "",
      "运行 `npm install my-plugin` 并查看 [文档](https://en.wikipedia.org/wiki/Foo_(bar))。",
      "",
      '<img src="https://example.com/logo.png" alt="logo" />',
      "",
      "```bash",
      "# 中文注释不应被修改",
      "npx my-plugin --check",
      "```",
    ].join("\n");

    const res = await translateMarkdown(input, { fetchFn, retryDelayMs: 0 });
    assert.equal(res.translated, true);
    assert.equal(res.detectedLang, "zh-CN");
    assert.equal(calls.length, 1);
    assert.match(res.text, /^## Installation Guide/);
    assert.ok(res.text.includes("`npm install my-plugin`"));
    assert.ok(res.text.includes("[Documentation](https://en.wikipedia.org/wiki/Foo_(bar))"));
    assert.ok(res.text.includes('<img src="https://example.com/logo.png" alt="logo" />'));
    assert.ok(res.text.includes("# 中文注释不应被修改\nnpx my-plugin --check"));
  });

  it("retries transient 429 responses and fails open when translation remains unavailable", async () => {
    const retryMock = makeMockTranslateFetch(async (q, attempt) => {
      if (attempt === 1) return { status: 429, body: {} };
      return { body: [[["Code helper plugin", q]], null, "zh-CN"] };
    });

    const okRes = await translateText("代码助手插件", {
      fetchFn: retryMock.fetchFn,
      maxRetries: 1,
      retryDelayMs: 0,
    });
    assert.equal(okRes.translated, true);
    assert.equal(okRes.text, "Code helper plugin");
    assert.equal(retryMock.calls.length, 2);

    const failMock = makeMockTranslateFetch(async () => new Error("Network offline"));
    const warnings = [];
    const failRes = await translateText("代码助手插件", {
      fetchFn: failMock.fetchFn,
      maxRetries: 1,
      retryDelayMs: 0,
      onWarn: (msg) => warnings.push(msg),
    });
    assert.equal(failRes.translated, false);
    assert.equal(failRes.text, "代码助手插件");
    assert.equal(warnings.length, 1);
  });

  it("falls back to original prose segment if placeholder tokens are corrupted", async () => {
    const { fetchFn } = makeMockTranslateFetch(async (q) => ({
      body: [[["Broken link without token", q]], null, "zh-CN"],
    }));

    const original = "查看 `cmd` 的用法。";
    const res = await translateMarkdown(original, { fetchFn, retryDelayMs: 0 });
    assert.equal(res.translated, false);
    assert.equal(res.text, original);
  });

  it("splits long text cleanly and translates summary, README, skills, and agents", async () => {
    const chunks = splitTextIntoChunks("第一段。\n\n第二段。\n\n第三段。", 8);
    assert.ok(chunks.length >= 2);

    const translations = new Map([
      ["智能代码助手", "Smart code assistant"],
      ["# 简介\n\n这是一个插件。", "# Introduction\n\nThis is a plugin."],
      ["检查代码风格", "Check code style"],
      ["自动修复语法错误", "Auto-fix syntax errors"],
    ]);

    const { fetchFn } = makeMockTranslateFetch(async (q) => ({
      body: [[[translations.get(q) || q, q]], null, "zh-CN"],
    }));

    const out = await translatePluginContent(
      {
        summary: "智能代码助手",
        readmeMarkdown: "# 简介\n\n这是一个插件。",
        skills: [
          { name: "lint", slashCommand: "/lint", description: "检查代码风格", file: "skills/lint/SKILL.md" },
          { name: "test", slashCommand: "/test", description: "Run unit tests", file: "skills/test/SKILL.md" },
        ],
        agents: [
          { name: "fixer", description: "自动修复语法错误", mainAgent: true, subagent: true, file: "agents/fixer.md" },
        ],
      },
      { fetchFn, retryDelayMs: 0 }
    );

    assert.equal(out.summary, "Smart code assistant");
    assert.equal(out.readmeMarkdown, "# Introduction\n\nThis is a plugin.");
    assert.equal(out.skills[0].description, "Check code style");
    assert.equal(out.skills[1].description, "Run unit tests");
    assert.equal(out.agents[0].description, "Auto-fix syntax errors");
    assert.deepEqual(out.translatedFields, ["summary", "readmeMarkdown", "skills", "agents"]);
  });

  it("opens translation cooldown circuit on 429 rate-limit and fails open immediately", async () => {
    resetTranslationCircuit();
    let callCount = 0;
    const { fetchFn } = makeMockTranslateFetch(async () => {
      callCount += 1;
      return { status: 429, body: {} };
    });

    try {
      const first = await translateText("智能代码助手", {
        fetchFn,
        maxRetries: 0,
        cooldownMs: 30_000,
        onWarn: () => {},
      });
      assert.equal(first.translated, false);
      assert.equal(callCount, 1);

      const second = await translateText("另一个中文插件描述", {
        fetchFn,
        maxRetries: 0,
        cooldownMs: 30_000,
        onWarn: () => {},
      });
      assert.equal(second.translated, false);
      assert.equal(callCount, 1);
    } finally {
      resetTranslationCircuit();
    }
  });
});
