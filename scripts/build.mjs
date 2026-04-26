import { mkdir, copyFile } from "node:fs/promises";
import { context, build } from "esbuild";

const watch = process.argv.includes("--watch");

const shared = {
  entryPoints: ["src/main.ts"],
  bundle: true,
  outfile: "dist/main.js",
  format: "iife",
  target: "es2017",
  platform: "browser",
  logLevel: "info",
};

async function copyUi() {
  await mkdir("dist", { recursive: true });
  await copyFile("src/ui.html", "dist/ui.html");
}

await copyUi();

if (watch) {
  const ctx = await context(shared);
  await ctx.watch();
  console.log("Watching Figma plugin sources...");
} else {
  await build(shared);
  console.log("Built dist/main.js and dist/ui.html");
}
