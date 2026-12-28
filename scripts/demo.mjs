// A server to try things on: a temporary folder, a made-up owner, and the sample clothes in demo/, whose backgrounds
// the real model removes while you wait. Nothing of it stays after it stops.
//   npm run demo                 the sample clothes
//   npm run demo -- <folder>     another folder with clothes.json and photos (up to 40, as many as one person may clean in ten minutes)
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url)), port = process.env.PORT ?? "8090", base = `http://localhost:${port}`, dir = mkdtempSync(join(tmpdir(), "daron-demo-")), from = process.argv[2] ?? join(root, "demo");
const p = spawn(process.execPath, ["--no-warnings", join(root, "dist", "index.js")], { env: { ...process.env, DATA_DIR: dir, PORT: port, DARON_MODEL: join(root, "model", "isnet-general-use.onnx") }, stdio: "inherit" });
const stop = (code = 0) => { p.kill(); rmSync(dir, { recursive: true, force: true }); process.exit(code); };
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop());
process.on("uncaughtException", (e) => { console.error(e.message); stop(1); });

let cookie = "";
async function call(method, path, body) {
  const photo = body instanceof Uint8Array, r = await fetch(`${base}/api/v1${path}`, { method, headers: { origin: base, cookie, ...(body ? { "content-type": photo ? "image/jpeg" : "application/json" } : {}) }, body: photo ? body : body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path}: ${await r.text()}`);
  cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") || cookie;
  return r.json();
}
for (let i = 0; i < 50; i++) { try { await fetch(`${base}/health`); break; } catch { await new Promise((ok) => setTimeout(ok, 100)); } }
const who = { name: "דוגמה", email: "demo@example.com", password: "a demo password" };
await call("POST", new URL(readFileSync(join(dir, "first-setup.txt"), "utf8").trim(), base).pathname, who);
for (const { photo, state, ...details } of JSON.parse(readFileSync(join(from, "clothes.json"), "utf8"))) {
  const g = await call("POST", "/garments", details);
  await call("PUT", `/garments/${g.id}/photo`, new Uint8Array(readFileSync(join(from, photo))));
  if (state !== "waiting") await call("PATCH", `/garments/${g.id}`, { state: state ?? "in" });
}
console.log(`\n${base}  ${who.email}  ${who.password}\n`);
