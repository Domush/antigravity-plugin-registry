import fs from "node:fs/promises";
import path from "node:path";
import { isLikelyNonEnglish } from "./translator.mjs";

const ENGLISH_README_BASENAME_RE = /^readme(?:[._-]en(?:[_-](?:us|gb))?|[._-]english)\.md$/i;

function englishReadmePriority(relPath) {
  const base = path.posix.basename(relPath).toLowerCase();
  if (base === "readme.en.md") return 0;
  if (base === "readme_en.md" || base === "readme-en.md") return 1;
  if (base.includes("en-us") || base.includes("en_us")) return 2;
  if (base.includes("en-gb") || base.includes("en_gb")) return 3;
  return 4;
}

function findBestEnglishReadme(files, dirPrefix) {
  const matches = files.filter((f) => {
    const dir = path.posix.dirname(f);
    const normalizedDir = dir === "." ? "" : dir.toLowerCase();
    return normalizedDir === dirPrefix && ENGLISH_README_BASENAME_RE.test(path.posix.basename(f));
  });
  if (matches.length === 0) return null;
  return [...matches].sort((a, b) => englishReadmePriority(a) - englishReadmePriority(b))[0];
}

/**
 * Select and read the best pre-install README from an extracted plugin repository,
 * preferring explicit English variants and English default READMEs over non-English ones.
 */
export async function selectAndReadReadme(sandboxDir, files, maxReadmeBytes) {
  const readCapped = async (relPath) => {
    if (!relPath) return null;
    const raw = await fs.readFile(path.join(sandboxDir, ...relPath.split("/")), "utf8");
    return { readmeFile: relPath, readmeMarkdown: raw.slice(0, maxReadmeBytes) };
  };

  const pluginEnFile = findBestEnglishReadme(files, ".antigravity-plugin");
  if (pluginEnFile) return readCapped(pluginEnFile);

  const pluginDefaultFile = files.find((f) => /^\.antigravity-plugin\/readme\.md$/i.test(f)) || null;
  const pluginDefault = await readCapped(pluginDefaultFile);
  if (pluginDefault && pluginDefault.readmeMarkdown.trim() && !isLikelyNonEnglish(pluginDefault.readmeMarkdown)) {
    return pluginDefault;
  }

  const rootEnFile = findBestEnglishReadme(files, "");
  if (rootEnFile) return readCapped(rootEnFile);

  const rootDefaultFile = files.find((f) => /^readme\.md$/i.test(f)) || null;
  const rootDefault = await readCapped(rootDefaultFile);
  if (!pluginDefault && rootDefault && rootDefault.readmeMarkdown.trim() && !isLikelyNonEnglish(rootDefault.readmeMarkdown)) {
    return rootDefault;
  }

  const docsEnFile = findBestEnglishReadme(files, "docs") || findBestEnglishReadme(files, "doc");
  if (docsEnFile) return readCapped(docsEnFile);

  return pluginDefault || rootDefault || { readmeFile: null, readmeMarkdown: "" };
}
