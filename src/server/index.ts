import { chmodSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { onlyPhotos } from "./closet/photos.ts";
import { loadConfig, serverVersion } from "./config.ts";
import { backupDaily } from "./kit/daily-backup.ts";
import { kind, log } from "./kit/log.ts";
import { backupAtStart } from "./kit/start-backup.ts";
import { startServer } from "./start.ts";

process.on("uncaughtException", (e) => { console.error(`uncaught exception: ${kind(e)}`); process.exit(1); });
process.on("unhandledRejection", (e) => console.error(`unhandled rejection: ${kind(e)}`));

const here = dirname(fileURLToPath(import.meta.url)); // dist
const config = loadConfig(), version = serverVersion(join(here, ".."));
process.umask(0o077); // what is written from here on is for the server's own user only
mkdirSync(config.dataDir, { recursive: true });
try { chmodSync(config.dataDir, 0o700); } catch { /* a mounted folder may not allow it */ }
// Before anything opens the data: a copy, so whatever this version changes can be undone.
try { backupAtStart(config.dataDir, log); } catch (e) { console.error(`start backup failed: ${(e as Error).message}`); }
onlyPhotos();
const s = await startServer(config, { programs: here, version });
backupDaily(config.dataDir, log);
const http = s.app.listen(config.port, config.host, () => log(`D-Aron ${version} on ${config.host}:${config.port}${config.publicUrl ? ", sign-in for AI apps on" : ""}`));
// A phone on a slow network sends a photo in a minute or two (route.ts gives everything else much less). Whoever opens
// many lines at once is let go, so that one of them does not take the place of all the others.
http.requestTimeout = 150_000; http.headersTimeout = 15_000; http.maxConnections = 2000;
if (!config.proxies) {
  const lines = new Map<string, number>(), MOST = 100;
  http.on("connection", (c) => {
    const from = c.remoteAddress ?? "", n = (lines.get(from) ?? 0) + 1;
    if (n > MOST && !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(from)) return void c.destroy();
    lines.set(from, n);
    c.once("close", () => { const left = lines.get(from)! - 1; if (left) lines.set(from, left); else lines.delete(from); });
  });
  if (config.publicUrl?.protocol === "https:") console.error("DARON_PROXIES is 0 and the public address is https: if a proxy stands in front, set it to 1, or the limits on wrong tries count everyone as one");
}
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => { log(`${sig}: stopping`); http.close(); s.close(); process.exit(0); });
