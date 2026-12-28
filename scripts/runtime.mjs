// Copies the few packages that a built server needs (scripts/build.mjs, NATIVE) with what they need themselves, for
// this machine only:  node scripts/runtime.mjs <folder>
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { NATIVE } from "./build.mjs";

const from = fileURLToPath(new URL("../node_modules/", import.meta.url)), to = join(process.argv[2] ?? "runtime", "node_modules"), done = new Set();
const other = (p) => /[/\\]bin[/\\]napi-v\d+[/\\](\w+)([/\\](\w+))?/.exec(p);
function take(name, must = true) {
  if (done.has(name)) return;
  if (!existsSync(join(from, name))) { if (must) throw new Error(`${name} is not installed`); return; } // optional ones for other machines never are
  done.add(name);
  cpSync(join(from, name), join(to, name), { recursive: true, filter: (p) => { const m = other(p); return !m || (m[1] === "linux" && (!m[3] || m[3] === process.arch)); } });
  const p = JSON.parse(readFileSync(join(from, name, "package.json"), "utf8"));
  // The runtime's own download helpers are for installing it, which is already done.
  for (const d of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) if (name !== "onnxruntime-node" || d === "onnxruntime-common") take(d, !p.optionalDependencies?.[d]);
}
for (const n of NATIVE) take(n);
console.log(`${done.size} packages in ${to}: ${[...done].sort().join(", ")}`.replaceAll(sep, "/"));
