// A copy of every database file and picture once a day, each opened and checked after it was written. Copies go to
// backups/daily-<date>/ in the data folder; the newest 14 are kept. Keep another copy on another machine.
//
// A picture never changes once it is written, so its copy is a second name for the same bytes (a hard link): it takes
// no more room, and it stays when the picture is deleted. Where the disk has no links, it is copied.
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** What a whole copy holds, by name and size. It is written last, and a copy without it is not used. */
export const LIST = "backup.json";
const KEEP = 14, SKIP = ["backups", "removed-spaces"];
const filesOf = (dir: string, end: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? (SKIP.includes(n) ? [] : filesOf(p, end)) : n.endsWith(end) ? [p] : []; });
const rows = (db: DatabaseSync) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map(({ name }) => [name, Number((db.prepare(`SELECT COUNT(*) n FROM "${name.replaceAll('"', '""')}"`).get() as { n: number }).n)]));

/** Copies and checks. Returns what was copied, or throws when a copy does not match. Nothing else runs meanwhile, so the pictures and the rows that name them are of one moment. */
export function backupNow(dataDir: string, day = new Date().toISOString().slice(0, 10)): { folder: string; files: number; pictures: number } {
  // Made beside and then put in place, so a copy that fails never costs the one that is already there.
  const done = join(dataDir, "backups", `daily-${day}`), folder = `${done}.part`, files = filesOf(dataDir, ".db"), pictures = filesOf(dataDir, ".webp");
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const f of pictures) {
    const to = join(folder, relative(dataDir, f));
    mkdirSync(dirname(to), { recursive: true });
    try { linkSync(f, to); } catch { copyFileSync(f, to); }
    if (statSync(to).size !== statSync(f).size) throw new Error("a picture was not copied whole");
  }
  for (const f of files) {
    const to = join(folder, relative(dataDir, f));
    mkdirSync(dirname(to), { recursive: true });
    const from = new DatabaseSync(f);
    try {
      from.exec("PRAGMA busy_timeout = 4000; BEGIN");
      const before = rows(from);
      from.exec("COMMIT");
      from.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`);
      const copy = new DatabaseSync(to, { readOnly: true });
      try {
        if ((copy.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check !== "ok") throw new Error(`the copy of ${relative(dataDir, f)} is damaged`);
        const after = rows(copy);
        for (const t of Object.keys(before)) if ((after[t] ?? 0) < before[t]!) throw new Error(`the copy of ${relative(dataDir, f)} misses rows`);
      } finally { copy.close(); }
    } finally { from.close(); }
  }
  writeFileSync(join(folder, LIST), JSON.stringify([...files, ...pictures].map((f) => relative(dataDir, f)).map((name) => ({ name, bytes: statSync(join(folder, name)).size }))));
  if (existsSync(done)) renameSync(done, `${done}.old`);
  renameSync(folder, done);
  rmSync(`${done}.old`, { recursive: true, force: true });
  const all = readdirSync(join(dataDir, "backups")).filter((n) => /^daily-\d{4}-\d{2}-\d{2}$/.test(n)).sort();
  for (const n of all.slice(0, Math.max(0, all.length - KEEP))) rmSync(join(dataDir, "backups", n), { recursive: true, force: true });
  return { folder: done, files: files.length, pictures: pictures.length };
}

export function backupDaily(dataDir: string, log: (s: string) => void) {
  const run = () => { try { const r = backupNow(dataDir); log(`daily backup: ${r.files} database files and ${r.pictures} pictures copied and checked`); } catch (e) { console.error(`daily backup failed: ${(e as Error).message}`); } };
  setTimeout(run, 30_000).unref();
  setInterval(run, 86_400_000).unref();
}
