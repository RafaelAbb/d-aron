// Puts a daily copy back in place: accounts, closets and pictures together, as they were at that moment.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { LIST } from "./kit/daily-backup.ts";

/** Whether another program has the data open: only the last one that holds a file may change how it is kept. */
function inUse(file: string): boolean {
  if (!existsSync(file)) return false;
  const db = new DatabaseSync(file);
  try { db.exec("PRAGMA busy_timeout = 300"); return (db.prepare("PRAGMA journal_mode = DELETE").get() as { journal_mode: string }).journal_mode !== "delete"; } catch (e) { return /locked|busy/i.test((e as Error).message); /* a damaged file is not in use, and is a reason to restore */ } finally { db.close(); }
}

/** Every database file of a copy made at a start, with what follows it. */
const databases = (dir: string, at = ""): string[] => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? databases(dir, join(at, e.name)) : /\.db(-wal|-shm)?$/.test(e.name) ? [join(at, e.name)] : []));
const photosOf = (dir: string): string[] => (existsSync(join(dir, "spaces")) ? readdirSync(join(dir, "spaces")).flatMap((s) => { const p = join("spaces", s, "photos"); return existsSync(join(dir, p)) ? readdirSync(join(dir, p)).filter((f) => f.endsWith(".webp")).map((f) => join(p, f)) : []; }) : []);

type Person = { id: string; name: string; password: string };
/** Who is in an accounts file, and who sees which closet. */
function peopleOf(file: string): { people: Map<string, Person>; places: Set<string> } | null {
  if (!existsSync(file)) return null;
  const db = new DatabaseSync(file);
  try {
    const people = db.prepare(`SELECT u.id, u.name, COALESCE(a.password, '') password FROM "user" u LEFT JOIN "account" a ON a."userId" = u.id AND a."providerId" = 'credential'`).all() as unknown as Person[];
    const places = db.prepare("SELECT m.space, m.user_id FROM members m JOIN spaces s ON s.id = m.space WHERE s.removed_at IS NULL").all() as { space: string; user_id: string }[];
    return { people: new Map(people.map((p) => [p.id, p])), places: new Set(places.map((p) => `${p.space} ${p.user_id}`)) };
  } catch { return null; /* what is being replaced may be damaged: that can be why */ } finally { db.close(); }
}

/**
 * Nothing is deleted: what was there moves to backups/before-restore-<time>/. People sign in again and agents are
 * connected again. A password that was changed after the copy stays the changed one. `back`: who was taken out after
 * the copy, and is in again.
 */
export function restore(dataDir: string, name: string): { files: number; before: string; back: string[]; /** Whether there was anything to compare the copy with. */ compared: boolean } {
  const from = join(dataDir, "backups", name), before = join(dataDir, "backups", `before-restore-${new Date().toISOString().replace(/[:.]/g, "-")}`), daily = name.startsWith("daily-");
  const list = daily ? (existsSync(join(from, LIST)) ? JSON.parse(readFileSync(join(from, LIST), "utf8")) as { name: string; bytes: number }[] : []) : databases(from).map((n) => ({ name: n, bytes: statSync(join(from, n)).size }));
  if (!list.some((f) => f.name === "accounts.db") || list.some((f) => !existsSync(join(from, f.name)) || statSync(join(from, f.name)).size !== f.bytes)) throw new Error("this is not a whole backup");
  if (inUse(join(dataDir, "accounts.db"))) throw new Error("the server is running on this data. Stop it first");
  const was = peopleOf(join(dataDir, "accounts.db"));
  mkdirSync(before, { recursive: true });
  for (const n of readdirSync(dataDir)) if (/^accounts\.db/.test(n) || n === "spaces") renameSync(join(dataDir, n), join(before, n));
  // Copied and not linked, so the backup stays as it is whatever happens next.
  const put = (root: string, n: string) => { const to = join(dataDir, n); mkdirSync(dirname(to), { recursive: true }); copyFileSync(join(root, n), to); };
  for (const f of list) put(from, f.name);
  if (!daily) for (const n of photosOf(before)) put(before, n); // a copy made at a start has no pictures of its own: those that are here now stay
  const now = peopleOf(join(dataDir, "accounts.db")), back = new Set<string>();
  const db = new DatabaseSync(join(dataDir, "accounts.db"));
  try {
    const has = (t: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t), at = new Date().toISOString();
    for (const t of ["session", "password_resets", "oauth_tokens", "oauth_codes", "oauth_pending"]) if (has(t)) db.exec(`DELETE FROM "${t}"`);
    for (const t of ["agent_keys", "invites"]) if (has(t)) db.prepare(`UPDATE ${t} SET revoked_at = ? WHERE revoked_at IS NULL`).run(at);
    if (was && now) {
      for (const p of now.people.values()) {
        const then = was.people.get(p.id);
        if (!then) back.add(p.name);
        else if (then.password && then.password !== p.password) db.prepare(`UPDATE "account" SET password = ? WHERE "userId" = ? AND "providerId" = 'credential'`).run(then.password, p.id);
      }
      for (const p of now.places) if (!was.places.has(p)) back.add(now.people.get(p.split(" ")[1]!)?.name ?? "?");
    }
  } finally { db.close(); }
  return { files: list.length, before, back: [...back], compared: !!was };
}
