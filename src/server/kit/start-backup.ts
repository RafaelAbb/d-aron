import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const KEEP = 10;

/** Whether a copy already holds these files as they are: a server that fails and starts again and again makes one copy and not ten, and the good one stays. */
const same = (dir: string, dataDir: string, files: string[]) => files.every((f) => { const c = join(dir, relative(dataDir, f)); return existsSync(c) && statSync(c).size === statSync(f).size && readFileSync(c).equals(readFileSync(f)); });

/**
 * Before the server opens anything: a plain copy of every SQLite file in the data folder (with its
 * -wal and -shm files) into backups/start-<time>/, so any change a new version makes to stored data
 * can be undone by putting the copy back. Runs before the databases are opened, so nothing is half
 * written. The newest 10 start copies are kept. Returns the folder name, or null when there was nothing.
 */
export function backupAtStart(dataDir: string, log: (s: string) => void): string | null {
  if (!existsSync(dataDir)) return null;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (name === "backups" || name === "removed-spaces") continue;
        walk(p);
      } else if (/\.db(-wal|-shm)?$/.test(name)) files.push(p);
    }
  };
  walk(dataDir);
  if (!files.some((f) => f.endsWith(".db"))) return null;
  const kept = existsSync(join(dataDir, "backups")) ? readdirSync(join(dataDir, "backups")).filter((n) => /^start-/.test(n)).sort() : [];
  // Files that only follow another (-wal, -shm) can change with nothing new in them.
  const main = files.filter((f) => !f.endsWith("-shm") && !(f.endsWith("-wal") && !statSync(f).size));
  if (kept.length && same(join(dataDir, "backups", kept.at(-1)!), dataDir, main)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const folder = `start-${stamp}`;
  const root = join(dataDir, "backups", folder);
  let bytes = 0;
  for (const f of files) {
    const to = join(root, relative(dataDir, f));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(f, to);
    bytes += statSync(f).size;
  }
  log(`start backup ${folder}: ${files.filter((f) => f.endsWith(".db")).length} database files, ${Math.round(bytes / 1024)} KB`);
  const old = readdirSync(join(dataDir, "backups")).filter((n) => /^start-/.test(n)).sort();
  for (const n of old.slice(0, Math.max(0, old.length - KEEP))) rmSync(join(dataDir, "backups", n), { recursive: true, force: true });
  return folder;
}
