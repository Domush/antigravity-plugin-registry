const PY_EXT_RE = /\.py$/i;

/**
 * Return an array of code-only strings (one per line) with comments replaced by spaces.
 */
export function extractCodeOnlyLines(lines, relPosix = "") {
  if (!Array.isArray(lines)) return [];

  if (PY_EXT_RE.test(relPosix)) {
    const out = [];
    let tripleQuote = null;
    for (const line of lines) {
      let buf = "";
      let i = 0;
      let quote = null;
      while (i < line.length) {
        if (tripleQuote) {
          if (line.startsWith(tripleQuote, i)) {
            tripleQuote = null;
            buf += "   ";
            i += 3;
          } else {
            buf += " ";
            i += 1;
          }
          continue;
        }
        const ch = line[i];
        if (quote) {
          buf += ch;
          if (ch === "\\" && i + 1 < line.length) {
            buf += line[i + 1];
            i += 2;
            continue;
          }
          if (ch === quote) quote = null;
          i += 1;
          continue;
        }
        if (line.startsWith('"""', i) || line.startsWith("'''", i)) {
          tripleQuote = line.slice(i, i + 3);
          buf += "   ";
          i += 3;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          buf += ch;
          i += 1;
          continue;
        }
        if (ch === "#") break;
        buf += ch;
        i += 1;
      }
      out.push(buf);
    }
    return out;
  }

  const out = [];
  let inBlockComment = false;
  for (const line of lines) {
    let buf = "";
    let i = 0;
    let quote = null;
    let inRegex = false;
    let inRegexClass = false;
    while (i < line.length) {
      if (inBlockComment) {
        if (line[i] === "*" && line[i + 1] === "/") {
          inBlockComment = false;
          buf += "  ";
          i += 2;
        } else {
          buf += " ";
          i += 1;
        }
        continue;
      }
      const ch = line[i];
      if (inRegex) {
        buf += ch;
        if (ch === "\\" && i + 1 < line.length) {
          buf += line[i + 1];
          i += 2;
          continue;
        }
        if (ch === "[") inRegexClass = true;
        else if (ch === "]") inRegexClass = false;
        else if (ch === "/" && !inRegexClass) inRegex = false;
        i += 1;
        continue;
      }
      if (quote) {
        buf += ch;
        if (ch === "\\" && i + 1 < line.length) {
          buf += line[i + 1];
          i += 2;
          continue;
        }
        if (ch === quote) quote = null;
        i += 1;
        continue;
      }
      if (ch === "/" && line[i + 1] === "/") break;
      if (ch === "/" && line[i + 1] === "*") {
        inBlockComment = true;
        buf += "  ";
        i += 2;
        continue;
      }
      if (ch === "/") {
        const tail = buf.slice(-32);
        const prevNonSpace = tail.trimEnd().slice(-1);
        const looksLikeRegex =
          !prevNonSpace ||
          "=(,[!:&|?{};".includes(prevNonSpace) ||
          /\b(?:return|throw|case|in|of|typeof|void|delete|await)\s*$/.test(tail);
        if (looksLikeRegex) {
          inRegex = true;
          inRegexClass = false;
          buf += ch;
          i += 1;
          continue;
        }
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
      }
      buf += ch;
      i += 1;
    }
    out.push(buf);
  }
  return out;
}
