#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const srcPath = path.join(repoRoot, "node_modules", "marked", "lib", "marked.esm.js");
const destDir = path.join(repoRoot, "site", "vendor");
const destPath = path.join(destDir, "marked.esm.js");

if (!fs.existsSync(srcPath)) {
  throw new Error(
    `Missing marked ESM artifact at ${srcPath}. Run "npm install" before running sync:marked.`
  );
}

fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(srcPath, destPath);
console.log(`Synced marked ESM build -> ${path.relative(repoRoot, destPath)}`);
