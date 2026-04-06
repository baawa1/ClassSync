import { mkdir, cp } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "dist");
const srcDir = path.join(__dirname, "src");
const watch = process.argv.includes("--watch");

const entryPoints = [
  "src/content/content-script.ts",
  "src/content/webflow-bridge.ts",
  "src/popup/popup.ts"
]
  .map((relativePath) => path.join(__dirname, relativePath))
  .filter((absolutePath) => existsSync(absolutePath));

if (entryPoints.length === 0) {
  throw new Error("No entry points found. Add extension source files under src/ before building.");
}

await mkdir(distDir, { recursive: true });

const ctx = await esbuild.context({
  entryPoints,
  outdir: distDir,
  outbase: srcDir,
  bundle: true,
  format: "iife",
  target: "chrome114",
  platform: "browser",
  sourcemap: true
});

if (watch) {
  await ctx.watch();
  console.log("Watching extension sources...");
} else {
  await ctx.rebuild();
  await ctx.dispose();
}

const manifestPath = path.join(__dirname, "manifest.json");
if (existsSync(manifestPath)) {
  await cp(manifestPath, path.join(distDir, "manifest.json"));
}

const popupHtmlPath = path.join(__dirname, "src/popup/popup.html");
if (existsSync(popupHtmlPath)) {
  await mkdir(path.join(distDir, "popup"), { recursive: true });
  await cp(popupHtmlPath, path.join(distDir, "popup/popup.html"));
}
