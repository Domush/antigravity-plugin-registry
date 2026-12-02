import { Marked } from "./vendor/marked.esm.js";
import {
  capContainerDepth,
  escapeHtml,
  escapeTextPreservingEntities,
  renderLinkElement,
  renderSafeImg,
  resolveSafeUrl,
  sanitizeHtmlToken,
  sanitizeMarkdownImageUrl,
  sanitizeMarkdownUrl,
} from "./markdown-sanitize.js";

export { escapeHtml, resolveSafeUrl, sanitizeMarkdownImageUrl, sanitizeMarkdownUrl };

/**
 * XSS-safe GitHub-Flavored Markdown renderer for the Antigravity Plugin Registry Portal.
 * Uses the vendored marked ESM build with strict HTML tag/attribute/URL sanitization.
 */

function renderFlattenedTokens(tokens, opts, htmlState) {
  let out = "";
  for (const tok of tokens || []) {
    if (tok.type === "image") {
      out += escapeHtml((tok.text || "").trim() || "Image");
    } else if (tok.type === "link") {
      out += renderFlattenedTokens(tok.tokens, opts, htmlState);
    } else if (tok.type === "strong") {
      out += `<strong>${renderFlattenedTokens(tok.tokens, opts, htmlState)}</strong>`;
    } else if (tok.type === "em") {
      out += `<em>${renderFlattenedTokens(tok.tokens, opts, htmlState)}</em>`;
    } else if (tok.type === "del") {
      out += `<del>${renderFlattenedTokens(tok.tokens, opts, htmlState)}</del>`;
    } else if (tok.type === "codespan") {
      out += `<code class="md-code">${escapeHtml(tok.text)}</code>`;
    } else if (tok.type === "br") {
      out += "<br />";
    } else if (tok.type === "html") {
      out += sanitizeHtmlToken(tok.text, opts, htmlState);
    } else if (tok.tokens) {
      out += renderFlattenedTokens(tok.tokens, opts, htmlState);
    } else {
      out += escapeTextPreservingEntities(tok.text ?? tok.raw ?? "");
    }
  }
  return out;
}

function hasNestedMediaOrLink(tokens) {
  for (const tok of tokens || []) {
    if (tok.type === "image" || tok.type === "link") return true;
    if (tok.tokens && hasNestedMediaOrLink(tok.tokens)) return true;
  }
  return false;
}

function flushOpenLinks(htmlState, targetDepth = 0) {
  let closing = "";
  while (htmlState.openLinks.length > targetDepth) {
    const linkState = htmlState.openLinks.pop();
    if (linkState === "button") closing += "</button>";
    else if (linkState === "anchor") closing += "</a>";
  }
  return closing;
}

function createMarkdownRenderer(opts) {
  const htmlState = { openLinks: [], openTables: 0, inMarkdownLink: false };

  const renderInlineScoped = (parser, tokens) => {
    const mark = htmlState.openLinks.length;
    return parser.parseInline(tokens) + flushOpenLinks(htmlState, mark);
  };

  const renderer = {
    heading({ tokens, depth }) {
      const level = Math.min(6, Math.max(1, depth));
      return `<h${level} class="md-h${level}">${renderInlineScoped(this.parser, tokens)}</h${level}>\n`;
    },
    code({ text, lang }) {
      const cleanLang = typeof lang === "string" ? lang.trim().split(/\s+/)[0] : "";
      const langAttr = /^[A-Za-z0-9_-]+$/.test(cleanLang)
        ? ` class="language-${escapeHtml(cleanLang)}"`
        : "";
      return `<pre class="md-pre"><code${langAttr}>${escapeHtml(text)}</code></pre>\n`;
    },
    codespan({ text }) {
      return `<code class="md-code">${escapeHtml(text)}</code>`;
    },
    blockquote({ tokens }) {
      const mark = htmlState.openLinks.length;
      const body = this.parser.parse(tokens).trim() + flushOpenLinks(htmlState, mark);
      return `<blockquote class="md-quote">${body}</blockquote>\n`;
    },
    hr() {
      return '<hr class="md-hr" />\n';
    },
    br() {
      return "<br />";
    },
    list(token) {
      const tag = token.ordered ? "ol" : "ul";
      const startAttr = token.ordered && token.start !== 1 ? ` start="${token.start}"` : "";
      const body = token.items.map((item) => this.listitem(item)).join("");
      return `<${tag} class="md-list"${startAttr}>${body}</${tag}>\n`;
    },
    checkbox({ checked }) {
      return `<input type="checkbox" disabled${checked ? " checked" : ""} /> `;
    },
    listitem(item) {
      const mark = htmlState.openLinks.length;
      let itemBody = "";
      if (item.loose) {
        itemBody += this.parser.parse(item.tokens);
      } else {
        for (const tok of item.tokens) {
          if (tok.type === "text" && tok.tokens) {
            itemBody += this.parser.parseInline(tok.tokens);
          } else if (tok.type === "text") {
            itemBody += escapeTextPreservingEntities(tok.text);
          } else {
            itemBody += this.parser.parse([tok]);
          }
        }
      }
      itemBody += flushOpenLinks(htmlState, mark);
      return `<li>${itemBody.trim()}</li>`;
    },
    paragraph({ tokens }) {
      return `<p>${renderInlineScoped(this.parser, tokens)}</p>\n`;
    },
    table(token) {
      const alignAttr = (idx) => (token.align[idx] ? ` style="text-align:${token.align[idx]}"` : "");
      const headCells = token.header
        .map((cell, idx) => `<th${alignAttr(idx)}>${renderInlineScoped(this.parser, cell.tokens)}</th>`)
        .join("");
      const bodyRows = token.rows
        .map((row) => {
          const tds = row
            .map((cell, idx) => `<td${alignAttr(idx)}>${renderInlineScoped(this.parser, cell.tokens)}</td>`)
            .join("");
          return `<tr>${tds}</tr>`;
        })
        .join("");
      return `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headCells}</tr></thead>${
        bodyRows ? `<tbody>${bodyRows}</tbody>` : ""
      }</table></div>\n`;
    },
    strong({ tokens }) {
      return `<strong>${this.parser.parseInline(tokens)}</strong>`;
    },
    em({ tokens }) {
      return `<em>${this.parser.parseInline(tokens)}</em>`;
    },
    del({ tokens }) {
      return `<del>${this.parser.parseInline(tokens)}</del>`;
    },
    image({ href, title, text }) {
      const altText = (text || "").trim() || "Image";
      const imgHtml = renderSafeImg(
        { src: href, alt: altText, title: title || "", className: "md-img" },
        opts
      );
      return imgHtml || escapeHtml(altText);
    },
    link({ href, title, tokens }) {
      const safeHref = sanitizeMarkdownUrl(href, opts);
      if (htmlState.inMarkdownLink) {
        return renderFlattenedTokens(tokens, opts, htmlState);
      }

      if (tokens?.length === 1 && tokens[0].type === "image") {
        const imgTok = tokens[0];
        const altText = (imgTok.text || "").trim() || "Badge";
        const badgeHtml = renderSafeImg(
          {
            src: imgTok.href,
            alt: altText,
            title: imgTok.title || "",
            className: "md-badge-img",
          },
          opts
        );
        return renderLinkElement(badgeHtml || escapeHtml(altText), safeHref, opts.linkMode, title || "");
      }

      const shouldFlatten = hasNestedMediaOrLink(tokens);
      const prevInLink = htmlState.inMarkdownLink;
      htmlState.inMarkdownLink = true;
      let innerHtml;
      try {
        innerHtml = shouldFlatten
          ? renderFlattenedTokens(tokens, opts, htmlState)
          : this.parser.parseInline(tokens);
      } finally {
        htmlState.inMarkdownLink = prevInLink;
      }
      return renderLinkElement(innerHtml, safeHref, opts.linkMode, title || "");
    },
    html({ text }) {
      return sanitizeHtmlToken(text, opts, htmlState);
    },
    text(token) {
      if ("tokens" in token && token.tokens) {
        return this.parser.parseInline(token.tokens);
      }
      return escapeTextPreservingEntities(token.text);
    },
  };

  return { renderer, htmlState };
}

/**
 * Render untrusted Markdown safely to HTML using marked (CommonMark + GFM) with strict sanitization.
 * @param {string | null | undefined} markdown
 * @param {{ linkMode?: "anchor" | "button", repoUrl?: string, sha?: string }} [options]
 * @returns {string}
 */
export function renderMarkdown(markdown, { linkMode = "anchor", repoUrl = "", sha = "" } = {}) {
  if (linkMode !== "anchor" && linkMode !== "button") {
    throw new TypeError(`Invalid linkMode "${linkMode}"; expected "anchor" or "button".`);
  }
  if (markdown === null || markdown === undefined || markdown === "") return "";
  if (typeof markdown !== "string") {
    throw new TypeError("renderMarkdown requires markdown to be a string, null, or undefined.");
  }

  const input = capContainerDepth(markdown.replaceAll("\0", "").replace(/\r\n?/g, "\n"));
  if (!input.trim()) return "";

  const opts = { linkMode, repoUrl, sha };
  const { renderer, htmlState } = createMarkdownRenderer(opts);
  const instance = new Marked({ gfm: true, breaks: false });
  instance.use({ renderer });

  let rendered = instance.parse(input).trim();
  rendered += flushOpenLinks(htmlState, 0);
  while (htmlState.openTables > 0) {
    htmlState.openTables -= 1;
    rendered += "</table></div>";
  }
  return rendered ? `<div class="md-body">${rendered}</div>` : "";
}
