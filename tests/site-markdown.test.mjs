import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  escapeHtml,
  renderMarkdown,
  resolveSafeUrl,
  sanitizeMarkdownImageUrl,
  sanitizeMarkdownUrl,
} from "../site/markdown.js";
import { MAX_CONTAINER_DEPTH, capContainerDepth } from "../site/markdown-sanitize.js";

const REPO_URL = "https://github.com/acme/sample-plugin";
const TEST_SHA = "1234567890abcdef1234567890abcdef12345678";

describe("site/markdown.js — marked GFM renderer and strict sanitization", () => {
  it("validates arguments and handles empty, nullish, NUL-byte, and CRLF inputs", () => {
    assert.equal(renderMarkdown(null), "");
    assert.equal(renderMarkdown(undefined), "");
    assert.equal(renderMarkdown(""), "");
    assert.equal(renderMarkdown("   \r\n\t  "), "");
    assert.equal(renderMarkdown("<!-- comment only -->"), "");

    assert.throws(
      () => renderMarkdown("hi", { linkMode: "raw" }),
      { name: "TypeError", message: /Invalid linkMode/ }
    );
    assert.throws(
      () => renderMarkdown(123),
      { name: "TypeError", message: /requires markdown to be a string/ }
    );
    assert.throws(
      () => renderMarkdown({ text: "hi" }),
      { name: "TypeError", message: /requires markdown to be a string/ }
    );

    const html = renderMarkdown("Line\0 one\r\nLine two\r\r###   ", { linkMode: "anchor" });
    assert.equal(html.includes("\0"), false);
    assert.equal(
      html,
      '<div class="md-body"><p>Line one\nLine two</p>\n<h3 class="md-h3"></h3></div>'
    );
  });

  it("renders headings, fenced code blocks, HRs, blockquotes, lists, task lists, and inline formatting", () => {
    const md = [
      "# Title",
      "###### Deep Heading",
      "",
      "---",
      "",
      "> Quoted **text**",
      "> Second line",
      "",
      "- Alpha",
      "* Beta",
      "",
      "3. Third",
      "4. Fourth",
      "",
      "- [x] Done",
      "- [ ] Pending",
      "",
      "```js",
      "const x = '<script>';",
      "```",
      "",
      "~~~",
      "unclosed fence at EOF",
    ].join("\n");

    const html = renderMarkdown(md);
    assert.match(html, /^<div class="md-body">[\s\S]*<\/div>$/);
    assert.match(html, /<h1 class="md-h1">Title<\/h1>/);
    assert.match(html, /<h6 class="md-h6">Deep Heading<\/h6>/);
    assert.match(html, /<hr class="md-hr" \/>/);
    assert.match(
      html,
      /<blockquote class="md-quote"><p>Quoted <strong>text<\/strong>\nSecond line<\/p><\/blockquote>/
    );
    assert.match(
      html,
      /<ul class="md-list"><li>Alpha<\/li><\/ul>\n<ul class="md-list"><li>Beta<\/li><\/ul>/
    );
    assert.match(html, /<ol class="md-list" start="3"><li>Third<\/li><li>Fourth<\/li><\/ol>/);
    assert.match(
      html,
      /<ul class="md-list"><li><input type="checkbox" disabled checked \/> Done<\/li><li><input type="checkbox" disabled \/> Pending<\/li><\/ul>/
    );
    assert.equal((html.match(/<input\b/g) || []).length, 2);
    assert.match(
      html,
      /<pre class="md-pre"><code class="language-js">const x = &#39;&lt;script&gt;&#39;;<\/code><\/pre>/
    );
    assert.match(html, /<pre class="md-pre"><code>unclosed fence at EOF<\/code><\/pre>/);
  });

  it("renders loose, multi-paragraph, ordered, and uppercase [X] task lists with one checkbox per item", () => {
    const looseTasks = renderMarkdown("- [x] Done\n\n- [ ] Pending");
    assert.equal(
      looseTasks,
      '<div class="md-body"><ul class="md-list"><li><p><input type="checkbox" disabled checked /> Done</p></li><li><p><input type="checkbox" disabled /> Pending</p></li></ul></div>'
    );
    assert.equal((looseTasks.match(/<input\b/g) || []).length, 2);

    const multiParaTask = renderMarkdown("- [x] First\n\n  Second\n\n- [ ] Next");
    assert.equal(
      multiParaTask,
      '<div class="md-body"><ul class="md-list"><li><p><input type="checkbox" disabled checked /> First</p>\n<p>Second</p></li><li><p><input type="checkbox" disabled /> Next</p></li></ul></div>'
    );
    assert.equal((multiParaTask.match(/<input\b/g) || []).length, 2);

    const orderedTasks = renderMarkdown("1. [x] First\n2. [ ] Second");
    assert.equal(
      orderedTasks,
      '<div class="md-body"><ol class="md-list"><li><input type="checkbox" disabled checked /> First</li><li><input type="checkbox" disabled /> Second</li></ol></div>'
    );
    assert.equal((orderedTasks.match(/<input\b/g) || []).length, 2);

    const uppercaseTask = renderMarkdown("- [X] Checked Upper");
    assert.equal(
      uppercaseTask,
      '<div class="md-body"><ul class="md-list"><li><input type="checkbox" disabled checked /> Checked Upper</li></ul></div>'
    );
    assert.equal((uppercaseTask.match(/<input\b/g) || []).length, 1);
  });

  it("renders inline code, emphasis, strikethrough, and bare GFM URLs without corrupting snake_case", () => {
    const md =
      "Use `snake_case_id` with **bold**, __strong__, *em*, _ital_, ~~old~~, and my_var_name. " +
      "Visit https://example.com/a_b?x=1&y=2.";

    const html = renderMarkdown(md);
    assert.match(html, /<code class="md-code">snake_case_id<\/code>/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<strong>strong<\/strong>/);
    assert.match(html, /<em>em<\/em>/);
    assert.match(html, /<em>ital<\/em>/);
    assert.match(html, /<del>old<\/del>/);
    assert.match(html, /my_var_name/);
    assert.match(
      html,
      /<a href="https:\/\/example\.com\/a_b\?x=1&amp;y=2" target="_blank" rel="noopener noreferrer" class="md-link">https:\/\/example\.com\/a_b\?x=1&amp;y=2<\/a>\./
    );
  });

  it("renders GFM tables and safely wraps, closes, or escapes raw HTML tables", () => {
    const gfmTable = [
      "| Name | Score |",
      "| :--- | ---: |",
      "| Alpha | 100 |",
    ].join("\n");
    const gfmHtml = renderMarkdown(gfmTable);
    assert.match(
      gfmHtml,
      /<div class="md-table-wrap"><table class="md-table"><thead><tr><th style="text-align:left">Name<\/th><th style="text-align:right">Score<\/th><\/tr><\/thead><tbody><tr><td style="text-align:left">Alpha<\/td><td style="text-align:right">100<\/td><\/tr><\/tbody><\/table><\/div>/
    );

    const rawTableHtml = renderMarkdown('<table><tr><td align="center" onclick="evil()">ok</td></tr></table>');
    assert.doesNotMatch(rawTableHtml, /onclick=/i);
    assert.match(
      rawTableHtml,
      /<div class="md-table-wrap"><table class="md-table"><tr><td style="text-align:center">ok<\/td><\/tr><\/table><\/div>/
    );

    const unmatchedClose = renderMarkdown("before\n\n</table>\n\nafter");
    assert.match(unmatchedClose, /&lt;\/table&gt;/);
    assert.doesNotMatch(unmatchedClose, /<\/table>/);

    const unclosedTable = renderMarkdown("<table><tr><td>dangling");
    assert.match(
      unclosedTable,
      /^<div class="md-body"><div class="md-table-wrap"><table class="md-table"><tr><td>dangling<\/table><\/div><\/div>$/
    );
  });

  it("sanitizes dangerous tags, event handlers, style attributes, HTML comments, and self-closing anchors", () => {
    const xss = [
      `<script>alert("xss")</script>`,
      `<svg onload="alert(1)"><circle r="10"/></svg>`,
      `<math><mi>x</mi></math>`,
      `<object data="https://evil.example/x.swf"></object>`,
      `<style>body { display: none; }</style>`,
      `<div onclick="alert(1)" style="background:url(javascript:alert(1))">Text</div>`,
      `<img src="https://example.com/pic.png" onerror="alert(1)" style="width:999px" width="120px" height="80">`,
      `<!-- <img src=x onerror=alert(1)> -->`,
      `<!-- unclosed <img src=x onerror=alert(1)>`,
    ].join("\n\n");

    const html = renderMarkdown(xss);
    assert.doesNotMatch(html, /<(?:script|svg|math|object|style|circle)\b/i);
    assert.doesNotMatch(html, /<[^>]*\son[a-z]+\s*=/i);
    assert.doesNotMatch(html, /style="/i);
    assert.doesNotMatch(html, /<img\b[^>]*src=x/i);
    assert.match(html, /<div>Text<\/div>/);
    assert.match(html, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/);
    assert.match(
      html,
      /<img class="md-img" src="https:\/\/example\.com\/pic\.png" alt="" width="120" height="80" loading="lazy" decoding="async" referrerpolicy="no-referrer" \/>/
    );
    assert.match(html, /&lt;!-- unclosed &lt;img src=x onerror=alert\(1\)&gt;/);

    const selfClosingAnchor = renderMarkdown("<a href=https://example.com/page/>Visit");
    assert.doesNotMatch(selfClosingAnchor, /\/>/);
    assert.match(
      selfClosingAnchor,
      /<a href="https:\/\/example\.com\/page" target="_blank" rel="noopener noreferrer" class="md-link">Visit<\/a>/
    );

    const unsafeRawAnchor = renderMarkdown('<a href="javascript:alert(1)">Blocked</a>');
    assert.doesNotMatch(unsafeRawAnchor, /<a\b|javascript:/i);
    assert.match(unsafeRawAnchor, /Blocked/);
  });

  it("blocks dangerous URL schemes in links and images while rendering safe md-img and md-badge-img", () => {
    const badUrls = [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "//evil.example/steal",
      "/root-relative/path",
    ];

    for (const bad of badUrls) {
      assert.equal(resolveSafeUrl(bad, { repoUrl: REPO_URL, sha: TEST_SHA }), null);
      const rendered = renderMarkdown(
        `[Click](${bad}) ![Pic](${bad}) [![Badge](${bad})](${bad})`,
        { repoUrl: REPO_URL, sha: TEST_SHA }
      );
      assert.doesNotMatch(rendered, /<a\b|<button\b|<img\b/i);
      assert.match(rendered, /Click Pic Badge/);
    }

    const tabObfuscated = "java\tscript:alert(1)";
    assert.equal(resolveSafeUrl(tabObfuscated, { repoUrl: REPO_URL, sha: TEST_SHA }), null);
    for (const payload of [
      `[Click](${tabObfuscated}) ![Pic](${tabObfuscated})`,
      `[Click](<${tabObfuscated}>)`,
      `<a href="${tabObfuscated}">Click</a> <img src="${tabObfuscated}" alt="Pic">`,
    ]) {
      const rendered = renderMarkdown(payload, { repoUrl: REPO_URL, sha: TEST_SHA });
      assert.doesNotMatch(rendered, /<a\b|<button\b|<img\b/i);
      assert.match(rendered, /Click/);
    }

    const md = [
      "[![Build Status](https://img.shields.io/badge/build-passing-green)](https://github.com/acme/sample-plugin/actions)",
      "![Architecture](./docs/arch.png)",
    ].join("\n\n");

    const html = renderMarkdown(md, { repoUrl: REPO_URL, sha: TEST_SHA });
    assert.match(
      html,
      /<a href="https:\/\/github\.com\/acme\/sample-plugin\/actions" target="_blank" rel="noopener noreferrer" class="md-link"><img class="md-badge-img" src="https:\/\/img\.shields\.io\/badge\/build-passing-green" alt="Build Status" loading="lazy" decoding="async" referrerpolicy="no-referrer" \/><\/a>/
    );
    assert.match(
      html,
      /<img class="md-img" src="https:\/\/raw\.githubusercontent\.com\/acme\/sample-plugin\/1234567890abcdef1234567890abcdef12345678\/docs\/arch\.png" alt="Architecture" loading="lazy" decoding="async" referrerpolicy="no-referrer" \/>/
    );
  });

  it("resolves relative GitHub blob/raw URLs, blocks traversal, and supports anchor vs button linkMode", () => {
    assert.equal(
      sanitizeMarkdownUrl("./docs/guide.md", { repoUrl: REPO_URL, sha: TEST_SHA }),
      `${REPO_URL}/blob/${TEST_SHA}/docs/guide.md`
    );
    assert.equal(
      sanitizeMarkdownImageUrl("./docs/arch.png", { repoUrl: REPO_URL, sha: TEST_SHA }),
      `https://raw.githubusercontent.com/acme/sample-plugin/${TEST_SHA}/docs/arch.png`
    );
    assert.equal(sanitizeMarkdownUrl("./docs/guide.md", { repoUrl: "", sha: TEST_SHA }), null);
    assert.equal(
      sanitizeMarkdownUrl("./docs/guide.md", { repoUrl: "https://gitlab.com/a/b", sha: TEST_SHA }),
      null
    );
    assert.equal(
      sanitizeMarkdownUrl("../../../other/repo/blob/main/x", { repoUrl: REPO_URL, sha: TEST_SHA }),
      null
    );

    const md = "[Open Guide](./README.md) and [External](https://en.wikipedia.org/wiki/Foo_(bar))";
    const anchorHtml = renderMarkdown(md, { linkMode: "anchor", repoUrl: REPO_URL, sha: TEST_SHA });
    assert.match(
      anchorHtml,
      /<a href="https:\/\/github\.com\/acme\/sample-plugin\/blob\/[^"]+\/README\.md" target="_blank" rel="noopener noreferrer" class="md-link">Open Guide<\/a>/
    );
    assert.match(
      anchorHtml,
      /<a href="https:\/\/en\.wikipedia\.org\/wiki\/Foo_\(bar\)" target="_blank" rel="noopener noreferrer" class="md-link">External<\/a>/
    );

    const buttonHtml = renderMarkdown(md, { linkMode: "button", repoUrl: REPO_URL, sha: TEST_SHA });
    assert.doesNotMatch(buttonHtml, /<a\b/);
    assert.match(
      buttonHtml,
      /<button type="button" class="md-link" data-open-url="https:\/\/github\.com\/acme\/sample-plugin\/blob\/[^"]+\/README\.md" title="[^"]+">Open Guide<\/button>/
    );
    assert.match(
      buttonHtml,
      /<button type="button" class="md-link" data-open-url="https:\/\/en\.wikipedia\.org\/wiki\/Foo_\(bar\)" title="[^"]+">External<\/button>/
    );
    assert.equal(escapeHtml(`a&b<c>"d"'e'`), "a&amp;b&lt;c&gt;&quot;d&quot;&#39;e&#39;");
  });

  it("handles nested images in links, empty targets, and balanced Wikipedia parentheses", () => {
    const nested = renderMarkdown("[Click ![Icon](https://img.shields.io/a.svg)](https://example.com)");
    assert.equal(
      nested,
      '<div class="md-body"><p><a href="https://example.com/" target="_blank" rel="noopener noreferrer" class="md-link">Click Icon</a></p></div>'
    );

    const nestedStrongImg = renderMarkdown("[**![Icon](https://img.shields.io/a.svg)**](https://example.com)");
    assert.doesNotMatch(nestedStrongImg, /<img\b/i);
    assert.equal(
      nestedStrongImg,
      '<div class="md-body"><p><a href="https://example.com/" target="_blank" rel="noopener noreferrer" class="md-link"><strong>Icon</strong></a></p></div>'
    );

    const nestedRawAnchor = renderMarkdown('[click <a href="https://evil.com">here](https://good.com)');
    assert.doesNotMatch(nestedRawAnchor, /<a\b[^>]*>[\s\S]*<a\b/i);
    assert.ok((nestedRawAnchor.match(/<a\b/gi) || []).length <= 1);

    const emptyImgBadge = renderMarkdown("[![Build]()](https://example.com/status)");
    assert.equal(
      emptyImgBadge,
      '<div class="md-body"><p><a href="https://example.com/status" target="_blank" rel="noopener noreferrer" class="md-link">Build</a></p></div>'
    );

    const emptyHrefBadge = renderMarkdown("[![Build](https://img.shields.io/a.svg)]()");
    assert.doesNotMatch(emptyHrefBadge, /<a\b|<button\b/);
    assert.match(emptyHrefBadge, /<img class="md-badge-img" src="https:\/\/img\.shields\.io\/a\.svg"/);

    const wiki = renderMarkdown("[wiki](https://en.wikipedia.org/wiki/Foo_(bar_(baz)))");
    assert.match(
      wiki,
      /<a href="https:\/\/en\.wikipedia\.org\/wiki\/Foo_\(bar_\(baz\)\)" target="_blank" rel="noopener noreferrer" class="md-link">wiki<\/a>/
    );
  });

  it("caps deeply nested container markers and withstands DoS payloads without RangeError", () => {
    assert.equal(MAX_CONTAINER_DEPTH, 32);

    const cappedQuotes = capContainerDepth("> ".repeat(100) + "leaf");
    assert.equal(cappedQuotes.startsWith("> ".repeat(32) + "leaf"), true);

    const multiLineList = Array.from(
      { length: 1500 },
      (_, i) => `${"  ".repeat(i % 60)}- item-${i}`
    ).join("\n");

    const dosPayloads = [
      ">\t".repeat(5000) + "x",
      "- ".repeat(2000) + "x",
      "> - ".repeat(2000) + "x",
      multiLineList,
      "```js\n" + "`".repeat(30000) + "\n```",
      "a " + "`".repeat(30000),
      "[".repeat(10000) + "](" + "a".repeat(10000),
    ];

    for (const payload of dosPayloads) {
      const start = performance.now();
      const out = renderMarkdown(payload);
      const elapsedMs = performance.now() - start;
      assert.equal(typeof out, "string");
      assert.equal(out.startsWith('<div class="md-body">'), true);
      assert.ok(elapsedMs < 5000, `Bounded completion exceeded 5000ms (${elapsedMs.toFixed(1)}ms)`);
    }

    assert.match(renderMarkdown(multiLineList), /item-0[\s\S]*item-1499/);
  });
});
