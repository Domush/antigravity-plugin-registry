const TRANSLATE_ENDPOINT =
  "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t";

const DEFAULT_TIMEOUT_MS = 6_000;
const DEFAULT_MAX_CHUNK_CHARS = 3_500;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 400;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000;

let rateLimitCooldownUntilMs = 0;

/**
 * Reset the shared translation rate-limit circuit breaker (primarily for tests).
 */
export function resetTranslationCircuit() {
  rateLimitCooldownUntilMs = 0;
}

const ENGLISH_STOPWORDS = new Set([
  "the", "and", "for", "with", "this", "that", "from", "your", "you", "are",
  "can", "will", "how", "use", "using", "into", "when", "all", "more", "not",
  "plugin", "plugins", "tool", "tools", "file", "files", "install", "usage",
]);

const NON_ENGLISH_LATIN_STOPWORDS = new Set([
  // Spanish
  "para", "con", "por", "una", "uno", "unos", "unas", "los", "las", "del",
  "como", "este", "esta", "estos", "estas", "herramienta", "herramientas", "sobre",
  // French
  "les", "des", "pour", "avec", "dans", "une", "sur", "cette", "cet", "qui",
  "est", "sont", "outil", "outils", "fichier", "fichiers",
  // German
  "der", "die", "das", "und", "für", "mit", "ein", "eine", "einer", "eines",
  "auf", "nicht", "von", "zum", "zur", "ist", "sind", "werkzeug",
  // Portuguese
  "uma", "dos", "das", "não", "são", "com", "para", "ferramenta", "ferramentas",
  // Italian
  "per", "degli", "delle", "questo", "questa", "strumento", "strumenti", "sono",
  // Dutch
  "het", "een", "voor", "niet", "zijn", "deze", "dit", "van",
  // Polish
  "jest", "dla", "oraz", "przez", "jako", "tego", "lub", "nie",
  // Turkish
  "için", "ile", "bir", "olan", "değil", "nasıl",
  // Vietnamese
  "của", "cho", "với", "các", "một", "trong", "này", "không",
]);

const FENCED_CODE_RE = /^([ \t]*(?:`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?\r?\n[ \t]*(?:`{3,}|~{3,})[ \t]*)(?:\r?\n|$)/gm;
const INLINE_CODE_RE = /`+[^`\r\n]+`+/g;
const MD_LINK_TARGET_RE = /\]\(((?:[^()\s]+|\([^()\s]*\))+(?:\s+"[^"]*")?)\)/g;
const URL_RE = /https?:\/\/[^\s<>)\]]+/gi;
const HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^>]*)?>/g;

function stripMarkdownNoise(text) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`[^`\r\n]+`/g, " ")
    .replace(/https?:\/\/[^\s<>)\]]+/gi, " ")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ");
}

/**
 * Heuristic check to detect whether prose is likely written in a non-English language.
 * Strips Markdown code blocks, inline code, URLs, and HTML tags before inspecting text.
 */
export function isLikelyNonEnglish(text) {
  if (typeof text !== "string" || !text.trim()) return false;

  const cleaned = stripMarkdownNoise(text);
  const letters = cleaned.match(/\p{Letter}/gu);
  if (!letters || letters.length === 0) return false;

  let latinCount = 0;
  let accentedLatinCount = 0;
  let nonLatinCount = 0;

  for (const ch of letters) {
    if (/\p{Script=Latin}/u.test(ch)) {
      latinCount += 1;
      if (/[^\u0000-\u007F]/.test(ch)) {
        accentedLatinCount += 1;
      }
    } else {
      nonLatinCount += 1;
    }
  }

  const totalLetters = latinCount + nonLatinCount;
  if (nonLatinCount >= 2 && nonLatinCount / totalLetters >= 0.5) {
    return true;
  }
  if (nonLatinCount >= 3 && (nonLatinCount / totalLetters >= 0.12 || nonLatinCount >= 30)) {
    return true;
  }

  if (latinCount === 0) return false;

  const words = (cleaned.toLowerCase().match(/\p{Script=Latin}+/gu) || []);
  let enStopwords = 0;
  let nonEnStopwords = 0;
  for (const w of words) {
    if (ENGLISH_STOPWORDS.has(w)) enStopwords += 1;
    if (NON_ENGLISH_LATIN_STOPWORDS.has(w)) nonEnStopwords += 1;
  }

  if (nonEnStopwords >= 2 && nonEnStopwords > enStopwords) {
    return true;
  }
  if (accentedLatinCount >= 3 && accentedLatinCount / latinCount >= 0.04 && enStopwords <= 1) {
    return true;
  }

  return false;
}

/**
 * Split text into chunks up to `maxChunkChars` on blank-line or line boundaries.
 */
export function splitTextIntoChunks(text, maxChunkChars = DEFAULT_MAX_CHUNK_CHARS) {
  if (typeof text !== "string" || text.length === 0) return [];
  if (text.length <= maxChunkChars) return [text];

  const chunks = [];
  let cursor = 0;

  while (cursor < text.length) {
    if (cursor + maxChunkChars >= text.length) {
      chunks.push(text.slice(cursor));
      break;
    }

    const slice = text.slice(cursor, cursor + maxChunkChars);
    let splitAt = slice.lastIndexOf("\n\n");
    if (splitAt > maxChunkChars * 0.3) {
      splitAt += 2;
    } else {
      splitAt = slice.lastIndexOf("\n");
      if (splitAt > maxChunkChars * 0.25) {
        splitAt += 1;
      } else {
        splitAt = slice.lastIndexOf(" ");
        splitAt = splitAt > maxChunkChars * 0.25 ? splitAt + 1 : maxChunkChars;
      }
    }

    chunks.push(text.slice(cursor, cursor + splitAt));
    cursor += splitAt;
  }

  return chunks;
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function parseGoogleTranslatePayload(payload) {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    throw new Error("Unexpected Google Translate payload shape");
  }
  const translatedText = payload[0]
    .map((part) => (Array.isArray(part) && typeof part[0] === "string" ? part[0] : ""))
    .join("");
  const detectedLang = typeof payload[2] === "string" ? payload[2] : null;
  return { translatedText, detectedLang };
}

/**
 * Request translation for a single chunk via Google Translate's free endpoint.
 * Retries transient 429/5xx responses and returns null on unrecoverable failure.
 */
async function requestGoogleTranslate(
  chunk,
  {
    fetchFn = globalThis.fetch,
    endpoint = TRANSLATE_ENDPOINT,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRetries = DEFAULT_MAX_RETRIES,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    cooldownMs = DEFAULT_RATE_LIMIT_COOLDOWN_MS,
    circuitBreaker = true,
    onWarn = (msg) => console.warn(msg),
  } = {}
) {
  if (typeof fetchFn !== "function") {
    throw new Error("requestGoogleTranslate requires a valid fetch implementation");
  }
  if (circuitBreaker && Date.now() < rateLimitCooldownUntilMs) {
    return null;
  }

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetchFn(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams({ q: chunk }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }

      if (!response.ok) {
        if (circuitBreaker && (response.status === 429 || response.status >= 500) && cooldownMs > 0) {
          rateLimitCooldownUntilMs = Date.now() + cooldownMs;
        }
        onWarn(`[translate] HTTP ${response.status} from translation endpoint; keeping original text.`);
        return null;
      }

      const payload = await response.json();
      const parsed = parseGoogleTranslatePayload(payload);
      if (!parsed.translatedText) return null;
      return parsed;
    } catch (err) {
      if (attempt < maxRetries) {
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }
      onWarn(`[translate] Request failed (${err.message}); keeping original text.`);
      return null;
    }
  }

  return null;
}

/**
 * Translate plain text to English when non-English is detected.
 * Fails open by returning the original text if translation is unnecessary or fails.
 */
export async function translateText(text, options = {}) {
  if (typeof text !== "string" || !text.trim()) {
    return { text: text || "", translated: false, detectedLang: null };
  }
  if (!isLikelyNonEnglish(text)) {
    return { text, translated: false, detectedLang: null };
  }

  const maxChunkChars = options.maxChunkChars || DEFAULT_MAX_CHUNK_CHARS;
  const chunks = splitTextIntoChunks(text, maxChunkChars);
  const translatedChunks = [];
  let detectedLang = null;

  for (const chunk of chunks) {
    const res = await requestGoogleTranslate(chunk, options);
    if (!res) {
      return { text, translated: false, detectedLang: null };
    }
    detectedLang = detectedLang || res.detectedLang;
    if (res.detectedLang && /^en(?:[-_]|$)/i.test(res.detectedLang)) {
      return { text, translated: false, detectedLang: res.detectedLang };
    }
    translatedChunks.push(res.translatedText);
  }

  return {
    text: translatedChunks.join(""),
    translated: true,
    detectedLang,
  };
}

function maskMarkdownSpans(prose) {
  const tokens = [];
  const register = (raw) => {
    const idx = tokens.length;
    tokens.push(raw);
    return `AGYPH${idx}X`;
  };

  // Protect inline code, then HTML tags (may contain URLs), link/image URL targets, and bare URLs
  let masked = prose.replace(INLINE_CODE_RE, (m) => register(m));
  masked = masked.replace(HTML_TAG_RE, (m) => register(m));
  masked = masked.replace(MD_LINK_TARGET_RE, (_m, target) => `](${register(target)})`);
  masked = masked.replace(URL_RE, (m) => register(m));

  return { masked, tokens };
}

function restoreMarkdownSpans(translated, tokens) {
  if (tokens.length === 0) return { text: translated, valid: true };

  const seen = new Set();
  const restored = translated.replace(/AGYPH\s*(\d+)\s*X/gi, (match, numStr) => {
    const idx = Number(numStr);
    if (!Number.isInteger(idx) || idx < 0 || idx >= tokens.length) return match;
    seen.add(idx);
    return tokens[idx];
  });

  if (seen.size !== tokens.length) {
    return { text: translated, valid: false };
  }
  return { text: restored, valid: true };
}

function splitMarkdownByFences(markdown) {
  const segments = [];
  let lastIndex = 0;

  for (const match of markdown.matchAll(FENCED_CODE_RE)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      segments.push({ type: "prose", text: markdown.slice(lastIndex, start) });
    }
    segments.push({ type: "code", text: match[0] });
    lastIndex = start + match[0].length;
  }

  if (lastIndex < markdown.length) {
    segments.push({ type: "prose", text: markdown.slice(lastIndex) });
  }

  return segments;
}

/**
 * Translate Markdown documentation to English while preserving fenced code blocks,
 * inline code spans, URLs, and HTML tags.
 */
export async function translateMarkdown(markdown, options = {}) {
  if (typeof markdown !== "string" || !markdown.trim()) {
    return { text: markdown || "", translated: false, detectedLang: null };
  }
  if (!isLikelyNonEnglish(markdown)) {
    return { text: markdown, translated: false, detectedLang: null };
  }

  const segments = splitMarkdownByFences(markdown);
  const outSegments = [];
  let anyTranslated = false;
  let detectedLang = null;

  for (const seg of segments) {
    if (seg.type === "code" || !isLikelyNonEnglish(seg.text)) {
      outSegments.push(seg.text);
      continue;
    }

    const { masked, tokens } = maskMarkdownSpans(seg.text);
    const res = await translateTextChunksRaw(masked, options);
    if (!res) {
      outSegments.push(seg.text);
      continue;
    }

    if (res.detectedLang && /^en(?:[-_]|$)/i.test(res.detectedLang)) {
      outSegments.push(seg.text);
      continue;
    }

    const { text: restored, valid } = restoreMarkdownSpans(res.text, tokens);
    if (!valid) {
      outSegments.push(seg.text);
      continue;
    }

    detectedLang = detectedLang || res.detectedLang;
    anyTranslated = true;
    outSegments.push(restored);
  }

  return {
    text: outSegments.join(""),
    translated: anyTranslated,
    detectedLang,
  };
}

async function translateTextChunksRaw(maskedText, options = {}) {
  const maxChunkChars = options.maxChunkChars || DEFAULT_MAX_CHUNK_CHARS;
  const chunks = splitTextIntoChunks(maskedText, maxChunkChars);
  const translatedChunks = [];
  let detectedLang = null;

  for (const chunk of chunks) {
    const res = await requestGoogleTranslate(chunk, options);
    if (!res) return null;
    detectedLang = detectedLang || res.detectedLang;
    translatedChunks.push(res.translatedText);
  }

  return { text: translatedChunks.join(""), detectedLang };
}

/**
 * Translate non-English plugin metadata fields (`summary`, `readmeMarkdown`,
 * `skills[].description`, and `agents[].description`) to English.
 */
async function mapBounded(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

export async function translatePluginContent(
  { summary = "", readmeMarkdown = "", skills = [], agents = [], maxReadmeBytes = 32 * 1024 },
  options = {}
) {
  const translatedFields = [];

  const [summaryRes, readmeRes] = await Promise.all([
    translateText(summary, options),
    translateMarkdown(readmeMarkdown, options),
  ]);
  const nextSummary = (summaryRes.translated ? summaryRes.text : summary).slice(0, 240);
  if (summaryRes.translated) translatedFields.push("summary");
  const nextReadme = (readmeRes.translated ? readmeRes.text : readmeMarkdown).slice(0, maxReadmeBytes);
  if (readmeRes.translated) translatedFields.push("readmeMarkdown");

  let anySkillTranslated = false;
  const nextSkills = await mapBounded(Array.isArray(skills) ? skills : [], 3, async (skill) => {
    const descRes = await translateText(skill?.description || "", options);
    if (descRes.translated) anySkillTranslated = true;
    return {
      ...skill,
      description: (descRes.translated ? descRes.text : skill?.description || "").slice(0, 240),
    };
  });
  if (anySkillTranslated) translatedFields.push("skills");

  let anyAgentTranslated = false;
  const nextAgents = await mapBounded(Array.isArray(agents) ? agents : [], 3, async (agent) => {
    const descRes = await translateText(agent?.description || "", options);
    if (descRes.translated) anyAgentTranslated = true;
    return {
      ...agent,
      description: (descRes.translated ? descRes.text : agent?.description || "").slice(0, 240),
    };
  });
  if (anyAgentTranslated) translatedFields.push("agents");

  return {
    summary: nextSummary,
    readmeMarkdown: nextReadme,
    skills: nextSkills,
    agents: nextAgents,
    translatedFields,
  };
}
