// Builds everything into dist/: the server, the cleaning program, and the site's files.
import { build } from "esbuild";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { art } from "./art.mjs";
import { icon } from "./icons.mjs";

/** Packages with programs of their own for each kind of machine. Everything else goes into dist/, so a running server needs only these two. */
export const NATIVE = ["sharp", "onnxruntime-node"];
const root = fileURLToPath(new URL("../", import.meta.url)), out = `${root}dist`;
export async function buildAll() {
  rmSync(`${root}dist`, { recursive: true, force: true });
  mkdirSync(`${out}/public`, { recursive: true });
  await build({ entryPoints: { site: `${root}src/site/main.ts` }, outdir: `${out}/public`, bundle: true, format: "esm", target: "es2022", minify: true });
  await build({ entryPoints: [`${root}src/site/site.css`], outfile: `${out}/public/site.css`, bundle: true, minify: true, target: ["safari17.5", "chrome123"], loader: { ".woff2": "file" }, assetNames: "[name]" });
  for (const n of [180, 192, 512]) writeFileSync(`${out}/public/icon-${n}.png`, icon(n));
  await art(root, `${out}/card`);
  await build({ entryPoints: ["index", "cli", "cut-worker"].map((f) => `${root}src/server/${f}.ts`), outdir: out, bundle: true, external: NATIVE, platform: "node", format: "esm", target: "node24", splitting: true, chunkNames: "part-[hash]", legalComments: "linked",
    banner: { js: 'import{createRequire as daronRequire}from"node:module";const require=daronRequire(import.meta.url);' } });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await buildAll(); console.log("built dist"); }
