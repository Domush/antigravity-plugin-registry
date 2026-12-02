/**
 * HTML sanitization, URL/image resolution, and depth-capping helpers for site/markdown.js.
 */

const SAFE_CONTAINER_TAGS = new Set([
  "p", "div", "span", "strong", "b", "em", "i", "del", "s", "code", "pre",
  "kbd", "sup", "sub", "details", "summary", "h1", "h2", "h3", "h4", "h5", "h6",
  "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "tr", "th", "td",
]);
const SAFE_VOID_TAGS = new Set(["br", "hr"]);
const ALIGNABLE_TAGS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "th", "td"]);
const ATTR_RE = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITY_UNESCAPED_RE = /[<>"']|&(?!(?:#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)/g;
const ESCAPE_CHAR_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const MAX_CONTAINER_DEPTH = 32;

/** Escape HTML metacharacters to prevent injection. */
export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Escape HTML metacharacters in prose tokens while preserving existing HTML character entities. */
export function escapeTextPreservingEntities(value) {
  return String(value ?? "").replace(ENTITY_UNESCAPED_RE, (ch) => ESCAPE_CHAR_MAP[ch]);
}

function advanceColumn(col, ch) {
  return ch === "\t" ? col + (4 - (col % 4)) : col + 1;
}

function consumeLeadingIndent(line, pos, col, maxStopCol) {
  let nextPos = pos;
  let nextCol = col;
  while (nextPos < line.length) {
    const ch = line[nextPos];
    if (ch !== " " && ch !== "\t") break;
    const stepCol = advanceColumn(nextCol, ch);
    if (stepCol > maxStopCol) break;
    nextPos += 1;
    nextCol = stepCol;
  }
  return { pos: nextPos, col: nextCol };
}

function matchListMarker(line, pos) {
  const ch = line[pos];
  if (ch === "-" || ch === "*" || ch === "+") {
    const after = line[pos + 1];
    if (after === " " || after === "\t" || after === undefined) {
      return { markerEnd: pos + 1, hasTrailingSpace: after === " " || after === "\t" };
    }
    return null;
  }
  if (ch >= "0" && ch <= "9") {
    let digits = 1;
    while (digits < 9 && line[pos + digits] >= "0" && line[pos + digits] <= "9") {
      digits += 1;
    }
    const delim = line[pos + digits];
    const after = line[pos + digits + 1];
    if ((delim === "." || delim === ")") && (after === " " || after === "\t" || after === undefined)) {
      return { markerEnd: pos + digits + 1, hasTrailingSpace: after === " " || after === "\t" };
    }
  }
  return null;
}

function isFenceToggle(line, activeFenceChar, activeFenceLen) {
  let pos = 0;
  let col = 0;
  while (pos < line.length && (line[pos] === " " || line[pos] === "\t")) {
    col = advanceColumn(col, line[pos]);
    if (col >= 4) return null;
    pos += 1;
  }
  const ch = line[pos];
  if (activeFenceChar) {
    if (ch !== activeFenceChar) return null;
    let count = 0;
    while (pos + count < line.length && line[pos + count] === activeFenceChar) count += 1;
    return count >= activeFenceLen && !line.slice(pos + count).trim()
      ? { char: "", len: 0 }
      : null;
  }
  if (ch === "`" || ch === "~") {
    let count = 0;
    while (pos + count < line.length && line[pos + count] === ch) count += 1;
    if (count >= 3) return { char: ch, len: count };
  }
  return null;
}

/**
 * Cap nested blockquote and list container depth (accounting for CommonMark 4-column tab stops)
 * so adversarial Markdown cannot trigger parser stack overflow (RangeError).
 */
export function capContainerDepth(input, maxDepth = MAX_CONTAINER_DEPTH) {
  if (!input.includes(">") && !input.includes("-") && !input.includes("*") && !input.includes("+") && !/\d[.)]/.test(input)) {
    return input;
  }
  const lines = input.split("\n");
  const maxIndentCols = maxDepth * 4;
  let activeFenceChar = "";
  let activeFenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const fenceTransition = isFenceToggle(line, activeFenceChar, activeFenceLen);
    if (activeFenceChar) {
      if (fenceTransition) {
        activeFenceChar = "";
        activeFenceLen = 0;
      }
      continue;
    }
    if (fenceTransition) {
      activeFenceChar = fenceTransition.char;
      activeFenceLen = fenceTransition.len;
      continue;
    }

    // Clamp excessive multi-line list indentation beyond maxDepth * 4 columns
    let leadPos = 0;
    let leadCol = 0;
    while (leadPos < line.length && (line[leadPos] === " " || line[leadPos] === "\t")) {
      leadCol = advanceColumn(leadCol, line[leadPos]);
      leadPos += 1;
    }
    if (leadCol > maxIndentCols) {
      line = " ".repeat(maxIndentCols) + line.slice(leadPos);
      lines[i] = line;
    }

    // Cap same-line container markers (blockquotes '>' and lists '- ', '* ', '+ ', '1. ')
    let pos = 0;
    let col = 0;
    let baseCol = 0;
    let depth = 0;
    let capEnd = -1;

    while (pos < line.length) {
      ({ pos, col } = consumeLeadingIndent(line, pos, col, baseCol + 3));
      if (pos >= line.length) break;

      if (line[pos] === ">") {
        pos += 1;
        col += 1;
        if (pos < line.length && (line[pos] === " " || line[pos] === "\t")) {
          const postCol = advanceColumn(col, line[pos]);
          baseCol = col + 1;
          col = postCol;
          pos += 1;
        } else {
          baseCol = col;
        }
        depth += 1;
        if (depth === maxDepth) capEnd = pos;
        continue;
      }

      const listMatch = matchListMarker(line, pos);
      if (listMatch) {
        col += listMatch.markerEnd - pos;
        pos = listMatch.markerEnd;
        if (listMatch.hasTrailingSpace) {
          const postCol = advanceColumn(col, line[pos]);
          baseCol = col + 1;
          col = postCol;
          pos += 1;
        } else {
          baseCol = col;
        }
        depth += 1;
        if (depth === maxDepth) capEnd = pos;
        continue;
      }
      break;
    }

    if (depth > maxDepth && capEnd !== -1) {
      lines[i] = line.slice(0, capEnd) + line.slice(pos);
    }
  }

  return lines.join("\n");
}

/**
 * Validate and resolve a Markdown link or image URL safely.
 * Allows http:/https: URLs or relative repo paths pinned to GitHub commit SHA (blob or raw).
 */
export function resolveSafeUrl(rawUrl, { repoUrl = "", sha = "", rawContent = false } = {}) {
  if (typeof rawUrl !== "string") return null;
  let cleaned = rawUrl.replaceAll("\0", "").trim();
  if (cleaned.startsWith("<") && cleaned.endsWith(">")) cleaned = cleaned.slice(1, -1).trim();
  if (!cleaned || /[\u0000-\u001f\u007f\s"'<>\\]/.test(cleaned)) return null;
  if (cleaned.startsWith("#") || cleaned.startsWith("/") || cleaned.startsWith("//")) return null;

  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(cleaned)) return null;

  const trimmedSha = typeof sha === "string" ? sha.trim() : "";
  if (typeof repoUrl !== "string" || !trimmedSha) return null;

  try {
    const parsedRepo = new URL(repoUrl.trim());
    if (parsedRepo.origin.toLowerCase() !== "https://github.com") return null;
    const segments = parsedRepo.pathname.split("/").filter(Boolean);
    if (segments.length < 2) return null;
    const repoPath = `${segments[0]}/${segments[1]}`;
    const base = rawContent
      ? `https://raw.githubusercontent.com/${repoPath}/${encodeURIComponent(trimmedSha)}/`
      : `https://github.com/${repoPath}/blob/${encodeURIComponent(trimmedSha)}/`;
    const baseUrl = new URL(base);
    const resolved = new URL(cleaned.replace(/^\.?\/+/, ""), baseUrl);
    if (resolved.origin !== baseUrl.origin) return null;
    return resolved.pathname.startsWith(baseUrl.pathname) ? resolved.href : null;
  } catch {
    return null;
  }
}

/** Validate and resolve a Markdown link URL safely. */
export function sanitizeMarkdownUrl(rawUrl, options = {}) {
  return resolveSafeUrl(rawUrl, { ...options, rawContent: false });
}

/** Validate and resolve an image URL safely, mapping relative repo paths to raw.githubusercontent.com. */
export function sanitizeMarkdownImageUrl(rawUrl, options = {}) {
  return resolveSafeUrl(rawUrl, { ...options, rawContent: true });
}

function sanitizeImageDimension(rawDim) {
  if (typeof rawDim !== "string" && typeof rawDim !== "number") return "";
  const cleaned = String(rawDim).trim().replace(/px$/i, "");
  return /^\d{1,4}%?$/.test(cleaned) ? cleaned : "";
}

function parseTagAttributes(attrSource) {
  const attrs = {};
  ATTR_RE.lastIndex = 0;
  let match;
  while ((match = ATTR_RE.exec(attrSource)) !== null) {
    const key = match[1].toLowerCase();
    attrs[key] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

export function renderSafeImg({ src, alt = "", title = "", width = "", height = "", className = "md-img" }, opts) {
  const safeSrc = sanitizeMarkdownImageUrl(src, opts);
  if (!safeSrc) return null;
  const w = sanitizeImageDimension(width);
  const h = sanitizeImageDimension(height);
  return `<img class="${escapeHtml(className)}" src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt)}"${
    title ? ` title="${escapeHtml(title)}"` : ""
  }${w ? ` width="${escapeHtml(w)}"` : ""}${h ? ` height="${escapeHtml(h)}"` : ""} loading="lazy" decoding="async" referrerpolicy="no-referrer" />`;
}

export function renderLinkElement(labelHtml, safeHref, linkMode, titleText = "") {
  if (!safeHref) return labelHtml;
  const hrefAttr = escapeHtml(safeHref);
  const titleAttr = titleText ? escapeHtml(titleText) : hrefAttr;
  return linkMode === "button"
    ? `<button type="button" class="md-link" data-open-url="${hrefAttr}" title="${titleAttr}">${labelHtml}</button>`
    : `<a href="${hrefAttr}" target="_blank" rel="noopener noreferrer" class="md-link"${
        titleText ? ` title="${titleAttr}"` : ""
      }>${labelHtml}</a>`;
}

function sanitizeTagChunk(chunk, opts, htmlState) {
  const tagRe = /<\/?[a-zA-Z][a-zA-Z0-9-]*\b[^>]*>/g;
  let out = "";
  let lastIndex = 0;
  let match;

  while ((match = tagRe.exec(chunk)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtml(chunk.slice(lastIndex, match.index));
    }
    lastIndex = match.index + match[0].length;
    const rawTag = match[0];
    const isClosing = rawTag.startsWith("</");
    const nameMatch = rawTag.match(/^<\/?([a-zA-Z][a-zA-Z0-9-]*)/);
    const tag = nameMatch ? nameMatch[1].toLowerCase() : "";
    const endSlice = rawTag.endsWith("/>") ? -2 : -1;

    if (tag === "img" && !isClosing) {
      const attrs = parseTagAttributes(rawTag.slice(4, endSlice));
      const imgHtml = renderSafeImg(
        {
          src: attrs.src,
          alt: attrs.alt || "",
          title: attrs.title || "",
          width: attrs.width || "",
          height: attrs.height || "",
          className: "md-img",
        },
        opts
      );
      out += imgHtml || escapeHtml(rawTag);
      continue;
    }

    if (tag === "a") {
      if (htmlState.inMarkdownLink) {
        continue;
      }
      if (isClosing) {
        const linkState = htmlState.openLinks.pop();
        if (linkState === "button") out += "</button>";
        else if (linkState === "anchor") out += "</a>";
        continue;
      }
      const attrs = parseTagAttributes(rawTag.slice(2, endSlice));
      const safeHref = sanitizeMarkdownUrl(attrs.href, opts);
      if (!safeHref) {
        htmlState.openLinks.push("rejected");
        continue;
      }
      htmlState.openLinks.push(opts.linkMode);
      const hrefAttr = escapeHtml(safeHref);
      out +=
        opts.linkMode === "button"
          ? `<button type="button" class="md-link" data-open-url="${hrefAttr}" title="${hrefAttr}">`
          : `<a href="${hrefAttr}" target="_blank" rel="noopener noreferrer" class="md-link">`;
      continue;
    }

    if (SAFE_VOID_TAGS.has(tag)) {
      out += isClosing ? "" : `<${tag}${tag === "hr" ? ' class="md-hr"' : ""} />`;
      continue;
    }

    if (SAFE_CONTAINER_TAGS.has(tag)) {
      if (tag === "table") {
        if (isClosing) {
          if (htmlState.openTables > 0) {
            htmlState.openTables -= 1;
            out += "</table></div>";
          } else {
            out += escapeHtml(rawTag);
          }
          continue;
        }
        htmlState.openTables += 1;
        out += '<div class="md-table-wrap"><table class="md-table">';
        continue;
      }

      if (isClosing) {
        out += `</${tag}>`;
        continue;
      }
      const attrs = parseTagAttributes(rawTag.slice(tag.length + 1, endSlice));
      const keptAttrs = [];
      if (ALIGNABLE_TAGS.has(tag) && typeof attrs.align === "string") {
        const align = attrs.align.trim().toLowerCase();
        if (align === "left" || align === "center" || align === "right") {
          keptAttrs.push(`style="text-align:${align}"`);
        }
      }
      if (tag === "details" && Object.prototype.hasOwnProperty.call(attrs, "open")) {
        keptAttrs.push("open");
      }
      if ((tag === "td" || tag === "th") && /^\d{1,2}$/.test(String(attrs.colspan || ""))) {
        keptAttrs.push(`colspan="${attrs.colspan}"`);
      }
      if ((tag === "td" || tag === "th") && /^\d{1,2}$/.test(String(attrs.rowspan || ""))) {
        keptAttrs.push(`rowspan="${attrs.rowspan}"`);
      }
      if (tag === "blockquote") keptAttrs.push('class="md-quote"');
      if (tag === "pre") keptAttrs.push('class="md-pre"');
      if (tag === "code") keptAttrs.push('class="md-code"');
      const attrSuffix = keptAttrs.length > 0 ? ` ${keptAttrs.join(" ")}` : "";
      out += `<${tag}${attrSuffix}>`;
      continue;
    }

    out += escapeHtml(rawTag);
  }

  if (lastIndex < chunk.length) {
    out += escapeHtml(chunk.slice(lastIndex));
  }
  return out;
}

/**
 * Sanitize raw HTML tokens: strip closed HTML comments (and escape unclosed ones) before tag allowlisting.
 */
export function sanitizeHtmlToken(rawHtml, opts, htmlState) {
  let out = "";
  let pos = 0;

  while (pos < rawHtml.length) {
    const commentStart = rawHtml.indexOf("<!--", pos);
    if (commentStart === -1) {
      out += sanitizeTagChunk(rawHtml.slice(pos), opts, htmlState);
      break;
    }
    if (commentStart > pos) {
      out += sanitizeTagChunk(rawHtml.slice(pos, commentStart), opts, htmlState);
    }
    const commentEnd = rawHtml.indexOf("-->", commentStart + 4);
    if (commentEnd === -1) {
      out += escapeHtml(rawHtml.slice(commentStart));
      break;
    }
    pos = commentEnd + 3;
  }

  return out;
}
