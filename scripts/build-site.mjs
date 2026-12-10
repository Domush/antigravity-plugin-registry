#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPluginPath, isValidPluginId } from "../site/filters.js";
import {
  DEFAULT_SITE_BASE_URL,
  normalizeSiteBaseUrl,
  prerenderIndexHtml,
  renderRobotsTxt,
  renderSitemapXml,
} from "./lib/seo-builder.mjs";
import { renderNotFoundHtml, renderPluginPageHtml } from "./lib/seo-templates.mjs";

async function readJsonOptional(filePath) {
  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new Error(`Could not read ${filePath}: ${err.message}`, { cause: err });
  }
  const clean = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  try {
    return JSON.parse(clean);
  } catch (err) {
    throw new Error(`Malformed JSON in ${filePath}: ${err.message}`, { cause: err });
  }
}

function resolveInsideDir(rootDir, relPath) {
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, relPath);
  if (absTarget !== absRoot && !absTarget.startsWith(`${absRoot}${path.sep}`)) {
    throw new Error(`Refusing path outside output directory: ${relPath}`);
  }
  return absTarget;
}

/**
 * Enrich an assembled Pages output directory with pre-rendered index.html,
 * per-plugin static HTML pages, sitemap.xml, robots.txt, and 404.html.
 */
export async function buildSiteDist(
  distDir,
  { siteBaseUrl = process.env.SITE_BASE_URL || DEFAULT_SITE_BASE_URL } = {}
) {
  if (typeof distDir !== "string" || !distDir.trim()) {
    throw new TypeError("buildSiteDist requires a non-empty distDir path.");
  }

  const absDist = path.resolve(distDir);
  const normalizedBaseUrl = normalizeSiteBaseUrl(siteBaseUrl);
  const indexHtmlPath = path.join(absDist, "index.html");
  const templateHtml = await fs.readFile(indexHtmlPath, "utf8");

  const indexDoc = await readJsonOptional(path.join(absDist, "index-v2.json"));
  const plugins = Array.isArray(indexDoc?.plugins) ? indexDoc.plugins : [];

  const prerenderedIndex = prerenderIndexHtml(templateHtml, {
    siteBaseUrl: normalizedBaseUrl,
    indexDoc,
  });
  await fs.writeFile(indexHtmlPath, prerenderedIndex, "utf8");

  let pagesWritten = 0;
  for (const plugin of plugins) {
    if (!isValidPluginId(plugin?.id)) {
      throw new Error(`Invalid plugin ID in index.json: "${plugin?.id}"`);
    }
    const detailRel = plugin.detailPath || `plugins/${plugin.id}.json`;
    const detailAbs = resolveInsideDir(absDist, detailRel);
    const detail = await readJsonOptional(detailAbs);

    const pluginRelDir = buildPluginPath(plugin.id);
    const outFile = resolveInsideDir(absDist, `${pluginRelDir}index.html`);
    const pageHtml = renderPluginPageHtml({
      plugin,
      detail,
      siteBaseUrl: normalizedBaseUrl,
    });

    await fs.mkdir(path.dirname(outFile), { recursive: true });
    await fs.writeFile(outFile, pageHtml, "utf8");
    pagesWritten += 1;
  }

  await fs.writeFile(path.join(absDist, "robots.txt"), renderRobotsTxt(normalizedBaseUrl), "utf8");
  await fs.writeFile(
    path.join(absDist, "sitemap.xml"),
    renderSitemapXml(normalizedBaseUrl, indexDoc),
    "utf8"
  );
  await fs.writeFile(path.join(absDist, "404.html"), renderNotFoundHtml(normalizedBaseUrl), "utf8");

  return {
    distDir: absDist,
    siteBaseUrl: normalizedBaseUrl,
    pluginsCount: plugins.length,
    pagesWritten,
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const targetDir = process.argv[2] || "./pages-dist";
  buildSiteDist(targetDir)
    .then((res) => {
      console.log(
        `[build-site] Built ${res.pagesWritten} plugin page(s), sitemap.xml, robots.txt, and 404.html in ${res.distDir}`
      );
    })
    .catch((err) => {
      console.error("[build-site] Fatal error:", err);
      process.exitCode = 1;
    });
}
