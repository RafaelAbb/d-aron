// Who may do what: spaces (each with its own data files), the people in them and their level, one-time
// invitations, and the keys of AI agents. A person holds a level in a space; an agent key belongs to one
// person in one space, holds some of that person's scopes, and stops the moment the person loses them.
import { existsSync, mkdirSync, readdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { Refused, UNSEEN, type Accounts, type Person } from "./accounts.ts";
import { sha, secret, shortId, nowIso, daysFromNow, tx, type Row } from "./db.ts";
import { log } from "./log.ts";

export type Level = "view" | "edit" | "manage";
export const LEVELS: Level[] = ["view", "edit", "manage"];
export const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);
const INVITE_DAYS = 7, KEY_DAYS = 90, MOST_KEYS = 20, MOST_INVITES = 50;

export interface AccessConfig {
  /** Start of every agent key, e.g. "rdr" → rdr_…; sign-in tokens use other prefixes. */
  keyPrefix: string;
  /** What each level lets a person, and at most their agents, do. The first scope is "look only". */
  scopes: Record<Level, readonly string[]>;
  dataDir: string;
}
export interface Space { id: string; name: string; createdAt: string }
export interface Member extends Person { level: Level; addedAt: string }
export interface Invite { id: string; kind: "member" | "space"; name: string; space: string | null; level: Level; expiresAt: string; createdAt: string }
export interface AgentKey { id: string; name: string; prefix: string; space: string; userId: string; scopes: string[]; app: string | null; createdAt: string; lastUsedAt: string | null; expiresAt: string | null }
/** An agent, as a request on /mcp carries it. */
export interface Agent { keyId: string; keyName: string; person: Person; space: string; scopes: string[] }

export function openAccess(accounts: Accounts, cfg: AccessConfig) {
  const { db } = accounts;
  db.exec(`
    CREATE TABLE IF NOT EXISTS access_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS server_admins (user_id TEXT PRIMARY KEY, added_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, removed_at TEXT);
    CREATE TABLE IF NOT EXISTS members (space TEXT NOT NULL, user_id TEXT NOT NULL, level TEXT NOT NULL, added_at TEXT NOT NULL, added_by TEXT, PRIMARY KEY (space, user_id));
    CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, name TEXT NOT NULL, space TEXT, level TEXT NOT NULL,
      created_by TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, used_by TEXT, revoked_at TEXT);
    CREATE TABLE IF NOT EXISTS agent_keys (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, name TEXT NOT NULL, space TEXT NOT NULL, user_id TEXT NOT NULL,
      scopes TEXT NOT NULL, client TEXT, created_at TEXT NOT NULL, expires_at TEXT, revoked_at TEXT, last_used_at TEXT);
    CREATE TABLE IF NOT EXISTS access_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, space TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT);
  `);
  const one = (sql: string, ...a: (string | number | null)[]) => db.prepare(sql).get(...a) as Row | undefined;
  const all = (sql: string, ...a: (string | number | null)[]) => db.prepare(sql).all(...a) as Row[];
  const run = (sql: string, ...a: (string | number | null)[]) => Number(db.prepare(sql).run(...a).changes);

  const event = (space: string | null, actor: string, action: string, detail = "") => {
    run("INSERT INTO access_events (at, space, actor, action, detail) VALUES (?, ?, ?, ?, ?)", nowIso(), space, actor, action, detail);
    log(`access: ${action}${space ? ` (space ${space})` : ""}`);
  };
  const label = (v: unknown, what = "שם") => {
    const s = String(v ?? "").replace(UNSEEN, "").replace(/[<>]/g, "").trim();
    if (!s || s.length > 60) throw new Refused(`צריך ${what}, עד 60 תווים`);
    return s;
  };
  const toSpace = (r: Row): Space => ({ id: String(r.id), name: String(r.name), createdAt: String(r.created_at) });
  const space = (id: string): Space | null => { const r = one("SELECT * FROM spaces WHERE id = ? AND removed_at IS NULL", id); return r ? toSpace(r) : null; };
  const spaceDir = (id: string) => { if (!/^[a-f0-9]{12}$/.test(id)) throw new Error("bad space id"); return join(cfg.dataDir, "spaces", id); };
  const levelOf = (sp: string, userId: string): Level | null => { const r = one("SELECT level FROM members WHERE space = ? AND user_id = ?", sp, userId); return isLevel(r?.level) ? r!.level as Level : null; };
  const isServerAdmin = (userId: string) => !!one("SELECT 1 x FROM server_admins WHERE user_id = ?", userId);
  const managers = (sp: string) => Number(one("SELECT COUNT(*) n FROM members WHERE space = ? AND level = 'manage'", sp)!.n);
  const revokeKeys = (where: string, ...a: string[]) => run(`UPDATE agent_keys SET revoked_at = '${nowIso()}' WHERE revoked_at IS NULL AND ${where}`, ...a);
  const makeSpace = (name: string, owner: Person, by: string): Space => {
    const id = shortId();
    run("INSERT INTO spaces (id, name, created_at) VALUES (?, ?, ?)", id, name, nowIso());
    run("INSERT INTO members (space, user_id, level, added_at, added_by) VALUES (?, ?, 'manage', ?, ?)", id, owner.id, nowIso(), by);
    mkdirSync(spaceDir(id), { recursive: true });
    return space(id)!;
  };
  const bytes = (dir: string): number => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? bytes(join(dir, e.name)) : statSync(join(dir, e.name)).size), 0) : 0);

  const api = {
    spaceDir,
    space,
    levelOf,
    isServerAdmin,
    scopesOf: (level: Level) => [...cfg.scopes[level]],
    // ----- the first person -----
    /** While the server has nobody: a one-time link's secret for making the first account (a new one each start). */
    setupToken(): string | null {
      if (accounts.count() > 0) return null;
      const token = secret("set_");
      run("INSERT INTO access_meta VALUES ('setup', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", sha(token));
      return token;
    },
    setupFits: (token: string) => accounts.count() === 0 && one("SELECT value FROM access_meta WHERE key = 'setup'")?.value === sha(token),
    async setUp(token: string, d: { name: string; email: string; password: string }, spaceName: string): Promise<{ person: Person; space: Space }> {
      if (!api.setupFits(token)) throw new Refused("הקישור כבר לא בתוקף", 404);
      run("DELETE FROM access_meta WHERE key = 'setup'"); // first, so it works once
      const person = await accounts.create(d);
      return tx(db, () => {
        run("INSERT INTO server_admins VALUES (?, ?)", person.id, nowIso());
        const s = makeSpace(label(spaceName, "שם לארון"), person, person.id);
        event(s.id, person.name, "server set up");
        return { person, space: s };
      });
    },

    // ----- spaces -----
    /** The spaces a person is in, oldest first. */
    spacesOf(userId: string): (Space & { level: Level })[] {
      return all("SELECT s.*, m.level FROM spaces s JOIN members m ON m.space = s.id WHERE m.user_id = ? AND s.removed_at IS NULL ORDER BY m.added_at", userId)
        .map((r) => ({ ...toSpace(r), level: r.level as Level }));
    },
    liveSpaces: () => all("SELECT * FROM spaces WHERE removed_at IS NULL ORDER BY created_at").map(toSpace),
    /** For the server's admin: that a space exists, how big it is and how many people it has. Nothing inside it. */
    spaceList: () => api.liveSpaces().map((s) => ({ ...s, people: Number(one("SELECT COUNT(*) n FROM members WHERE space = ?", s.id)!.n), bytes: bytes(spaceDir(s.id)) })),
    /** Takes a space away. Its files move to removed-spaces/, where they can be put back by hand. */
    removeSpace(id: string, by: Person): boolean {
      if (!space(id)) return false;
      run("UPDATE spaces SET removed_at = ? WHERE id = ?", nowIso(), id);
      revokeKeys("space = ?", id);
      const from = spaceDir(id);
      if (existsSync(from)) {
        const to = join(cfg.dataDir, "removed-spaces");
        mkdirSync(to, { recursive: true });
        renameSync(from, join(to, `${id}-${nowIso().replace(/[:.]/g, "-")}`));
      }
      event(id, by.name, "space removed");
      return true;
    },

    // ----- people -----
    members: (sp: string): Member[] => all('SELECT u.id, u.name, u.email, m.level, m.added_at FROM members m JOIN "user" u ON u.id = m.user_id WHERE m.space = ? ORDER BY m.added_at', sp)
      .map((r) => ({ id: String(r.id), name: String(r.name), email: String(r.email), level: r.level as Level, addedAt: String(r.added_at) })),
    removeMember(sp: string, userId: string, by: Person) {
      const now = levelOf(sp, userId);
      if (!now) throw new Refused("האדם הזה לא מוזמן לארון", 404);
      if (now === "manage" && managers(sp) < 2) throw new Refused("לארון חייבים להישאר בעלים");
      run("DELETE FROM members WHERE space = ? AND user_id = ?", sp, userId);
      revokeKeys("space = ? AND user_id = ?", sp, userId);
      event(sp, by.name, "person removed", accounts.byId(userId)?.name ?? "");
    },

    // ----- invitations -----
    invite(o: { kind: "member" | "space"; name: string; space?: string; level?: Level }, by: Person): { id: string; token: string; expiresAt: string } {
      const name = label(o.name), token = secret("inv_"), id = shortId(), expiresAt = daysFromNow(INVITE_DAYS);
      if (o.kind === "member" && !(o.space && space(o.space))) throw new Refused("אין ארון כזה", 404);
      if (api.openInvites(o.kind === "member" ? { space: o.space! } : { kind: "space" }).length >= MOST_INVITES) throw new Refused("יש הרבה הזמנות פתוחות. קודם צריך לבטל כמה", 409);
      run("INSERT INTO invites (id, token_hash, kind, name, space, level, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, sha(token), o.kind, name, o.kind === "member" ? o.space! : null, o.kind === "space" ? "manage" : o.level ?? "view", by.id, nowIso(), expiresAt);
      event(o.space ?? null, by.name, "invitation made", o.kind);
      return { id, token, expiresAt };
    },
    openInvites: (where: { space: string } | { kind: "space" }): Invite[] =>
      all(`SELECT * FROM invites WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > ? AND ${"space" in where ? "space = ?" : "kind = ?"} ORDER BY created_at DESC`, nowIso(), "space" in where ? where.space : where.kind)
        .map((r) => ({ id: String(r.id), kind: r.kind as Invite["kind"], name: String(r.name), space: r.space as string | null, level: r.level as Level, expiresAt: String(r.expires_at), createdAt: String(r.created_at) })),
    cancelInvite: (id: string, where: { space: string } | { kind: "space" }) =>
      run(`UPDATE invites SET revoked_at = ? WHERE id = ? AND used_at IS NULL AND ${"space" in where ? "space = ?" : "kind = ?"}`, nowIso(), id, "space" in where ? where.space : where.kind) > 0,
    /** What an invitation link offers, while it can still be used. */
    inviteFor(token: string): (Invite & { spaceName: string; from: string }) | null {
      const r = one("SELECT * FROM invites WHERE token_hash = ?", sha(token));
      if (!r || r.used_at || r.revoked_at || String(r.expires_at) <= nowIso()) return null;
      // An invitation is worth what its maker may still give.
      const by = String(r.created_by), sp = r.space as string | null;
      if (r.kind === "space" ? !isServerAdmin(by) : levelOf(sp!, by) !== "manage") return null;
      const s = sp ? space(sp) : null;
      if (sp && !s) return null;
      return { id: String(r.id), kind: r.kind as Invite["kind"], name: String(r.name), space: sp, level: r.level as Level, expiresAt: String(r.expires_at), createdAt: String(r.created_at),
        spaceName: s?.name ?? String(r.name), from: accounts.byId(by)?.name ?? "" };
    },
    /** Uses the invitation for `person`. It works once. */
    accept(token: string, person: Person): Space {
      return tx(db, () => {
        const inv = api.inviteFor(token);
        if (!inv) throw new Refused("הקישור כבר לא בתוקף: נוצל, פג או בוטל", 404);
        if (inv.kind === "member" && levelOf(inv.space!, person.id)) throw new Refused("כבר יש לך גישה לארון הזה", 409);
        run("UPDATE invites SET used_at = ?, used_by = ? WHERE id = ?", nowIso(), person.id, inv.id);
        if (inv.kind === "space") {
          const s = makeSpace(label(inv.name), person, "invitation");
          event(s.id, person.name, "space made from an invitation");
          return s;
        }
        run("INSERT INTO members (space, user_id, level, added_at, added_by) VALUES (?, ?, ?, ?, 'invitation')", inv.space!, person.id, inv.level, nowIso());
        event(inv.space!, person.name, "joined", inv.level);
        return space(inv.space!)!;
      });
    },

    // ----- agents -----
    /** A new key for a person's agent, shown once. Looking only, unless the person picked more, and for 90 days unless they said otherwise (null: until removed). An app that signs in renews by itself. */
    makeKey(person: Person, sp: string, o: { name: string; level?: "view" | "edit"; /** Chosen one by one; looking is always in. */ scopes?: string[]; client?: string; days?: number | null }): { id: string; key: string; scopes: string[] } {
      const mine = levelOf(sp, person.id);
      if (!mine) throw new Refused("אין לך גישה לארון הזה", 403);
      if (api.keys(sp, person.id).filter((k) => !k.expiresAt || k.expiresAt > nowIso()).length >= MOST_KEYS) throw new Refused("יש כבר הרבה אג'נטים מחוברים. קודם צריך לנתק אחד", 409);
      const scopes = api.allowed(mine, o.scopes ?? cfg.scopes[o.level ?? "view"]);
      const prefix = secret(`${cfg.keyPrefix}_`, 6).replace(/-/g, "x").slice(0, cfg.keyPrefix.length + 9);
      const key = secret(`${prefix}_`), id = shortId();
      const days = o.days === undefined ? (o.client ? null : KEY_DAYS) : o.days;
      if (days !== null && !(days >= 1 && days <= 3650)) throw new Refused("תוקף: יום עד עשר שנים");
      run("INSERT INTO agent_keys (id, key_hash, prefix, name, space, user_id, scopes, client, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, sha(key), prefix, label(o.name, "שם לסוכן"), sp, person.id, scopes.join(","), o.client ?? null, nowIso(), days ? daysFromNow(days) : null);
      event(sp, person.name, "agent key made", scopes.length > 1 ? "edit" : "view");
      return { id, key, scopes };
    },
    /** Of what was asked, what someone of this level may give an agent. */
    allowed: (level: Level, asked: readonly string[]): string[] => cfg.scopes[level].filter((s) => asked.includes(s) || cfg.scopes.view.includes(s)),
    /** Changes what a key may do, up to what its person may do. */
    setKeyScopes(id: string, sp: string, asked: string[], by: Person): string[] | null {
      const r = one("SELECT user_id FROM agent_keys WHERE id = ? AND space = ? AND revoked_at IS NULL", id, sp);
      const level = r && levelOf(sp, String(r.user_id));
      if (!level) return null;
      const scopes = api.allowed(level, asked);
      run("UPDATE agent_keys SET scopes = ? WHERE id = ?", scopes.join(","), id);
      event(sp, by.name, "agent key changed", scopes.length > 1 ? "edit" : "view");
      return scopes;
    },
    /** The agent behind a key id, with what it may do right now, or null when it may do nothing. */
    agentById(id: string): Agent | null {
      const r = one("SELECT * FROM agent_keys WHERE id = ?", id);
      if (!r || r.revoked_at || (r.expires_at && String(r.expires_at) <= nowIso())) return null;
      const s = space(String(r.space)), person = accounts.byId(String(r.user_id)), level = levelOf(String(r.space), String(r.user_id));
      if (!s || !person || !level) return null;
      const scopes = String(r.scopes).split(",").filter((x) => cfg.scopes[level].includes(x));
      if (!scopes.length) return null;
      if (!r.last_used_at || Date.now() - Date.parse(String(r.last_used_at)) > 60_000) run("UPDATE agent_keys SET last_used_at = ? WHERE id = ?", nowIso(), id);
      return { keyId: id, keyName: String(r.name), person, space: s.id, scopes };
    },
    agentByKey(key: string): Agent | null {
      if (!key.startsWith(`${cfg.keyPrefix}_`) || key.length > 200) return null;
      const r = one("SELECT id FROM agent_keys WHERE key_hash = ?", sha(key));
      return r ? api.agentById(String(r.id)) : null;
    },
    /** A space's keys: a person's own, or (for who manages the space) everyone's. */
    keys: (sp: string, userId?: string): (AgentKey & { person: string })[] =>
      all(`SELECT k.*, u.name AS person FROM agent_keys k JOIN "user" u ON u.id = k.user_id WHERE k.space = ? AND k.revoked_at IS NULL ${userId ? "AND k.user_id = ?" : ""} ORDER BY k.created_at DESC`, ...(userId ? [sp, userId] : [sp]))
        .map((r) => ({ id: String(r.id), name: String(r.name), prefix: String(r.prefix), space: sp, userId: String(r.user_id), person: String(r.person), scopes: String(r.scopes).split(","),
          app: r.client as string | null, createdAt: String(r.created_at), lastUsedAt: r.last_used_at as string | null, expiresAt: r.expires_at as string | null })),
    revokeKey(id: string, sp: string, by: Person, own: boolean): boolean {
      const ok = run(`UPDATE agent_keys SET revoked_at = ? WHERE id = ? AND space = ? AND revoked_at IS NULL ${own ? "AND user_id = ?" : ""}`, nowIso(), id, sp, ...(own ? [by.id] : [])) > 0;
      if (ok) event(sp, by.name, "agent key removed");
      return ok;
    },
    /** Ends one key wherever it is: its sign-in was taken back, or may have been copied. */
    endKey: (id: string) => revokeKeys("id = ?", id) > 0,
    /** Ends every agent a person connected: their password was replaced through a link. */
    endKeysOf: (userId: string) => revokeKeys("user_id = ?", userId),
    /** Whether an app that signs in has a live connection. */
    clientInUse: (client: string) => !!one("SELECT 1 x FROM agent_keys WHERE client = ? AND revoked_at IS NULL", client),
    /** One connection per person, space and app: approving again replaces the earlier one. */
    revokeClientKeys: (userId: string, sp: string, client: string) => revokeKeys("user_id = ? AND space = ? AND client = ?", userId, sp, client),

    // ----- leaving -----
    /** Removes an account from the server. Not while it is the only manager of a space, or the only admin. */
    removeAccount(userId: string) {
      const only = all("SELECT space FROM members WHERE user_id = ? AND level = 'manage'", userId).filter((r) => space(String(r.space)) && managers(String(r.space)) < 2);
      if (only.length) throw new Refused("לחשבון הזה יש ארון. קודם צריך להסיר את הארון");
      if (isServerAdmin(userId) && Number(one("SELECT COUNT(*) n FROM server_admins")!.n) < 2) throw new Refused("זה מנהל השרת היחיד");
      tx(db, () => {
        run("DELETE FROM members WHERE user_id = ?", userId);
        run("DELETE FROM server_admins WHERE user_id = ?", userId);
        revokeKeys("user_id = ?", userId);
        accounts.remove(userId);
      });
    },
  };
  return api;
}
export type Access = ReturnType<typeof openAccess>;
