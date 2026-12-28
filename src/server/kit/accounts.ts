// One account per person: email and password through Better Auth, sessions in a cookie. Nobody signs up by
// themselves: an account is made from an invitation (or the first-setup link), and a forgotten password is
// reset with a one-time link that a server admin makes, or that the command line prints on the machine
// itself. No email server is needed anywhere.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { openDb, sha, secret, nowIso, daysFromNow, type Db, type Row } from "./db.ts";

export interface Person { id: string; name: string; email: string }
export interface Session { id: string; person: Person; createdAt: string }
export const MIN_PASSWORD = 10;

/** A refusal the person can read (the site shows it as it is). */
export class Refused extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

/** The key that signs session cookies: from the environment, else made once and kept in the data folder. */
export function authSecret(file: string, env?: string): string {
  if (env && env.length < 32) throw new Error("the secret that signs the sessions needs at least 32 characters");
  if (env) return env;
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  mkdirSync(dirname(file), { recursive: true });
  const s = randomBytes(48).toString("base64url");
  writeFileSync(file, `${s}\n`, { mode: 0o600 });
  return s;
}

const EMAIL = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z0-9\-]{2,}$/; // letters that a sign-in accepts: a name in Hebrew here would make an account nobody can enter
/** Letters that cannot be seen, or that turn the text around them: they have no place in a name. */
export const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;
const cleanName = (v: unknown) => String(v ?? "").replace(UNSEEN, "").trim();

export function checkDetails(d: { name?: unknown; email?: unknown; password?: unknown }) {
  const name = cleanName(d.name), email = String(d.email ?? "").trim().toLowerCase(), password = String(d.password ?? "");
  if (!name || name.length > 60) throw new Refused("צריך שם, עד 60 תווים");
  if (!EMAIL.test(email) || email.length > 200) throw new Refused("כתובת המייל לא תקינה");
  checkPassword(password);
  return { name, email, password };
}
export function checkPassword(p: unknown): asserts p is string {
  if (typeof p !== "string" || p.length < MIN_PASSWORD) throw new Refused(`הסיסמה צריכה להיות באורך ${MIN_PASSWORD} תווים לפחות`);
  if (p.length > 128) throw new Refused("הסיסמה ארוכה מדי");
  // The first ones that anybody tries: few different letters, a row of the keyboard, or a known word with numbers after it.
  const plain = p.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (new Set(p).size < 5 || /^\d+$/.test(plain) || ["1234567890123", "qwertyuiopasdfghjklzxcvbnm", "abcdefghijklmnopqrstuvwxyz"].some((r) => plain.length > 5 && r.includes(plain)) || /^(passw[o0]rd|qwerty(uiop)?|letmein|welcome|iloveyou|admin(istrator)?|changeme|1q2w3e4r(5t)?(6y)?)\d*$/.test(plain)) throw new Refused("הסיסמה הזו קלה מדי לניחוש. משפט קצר עובד טוב");
}

export async function openAccounts(o: { path: string; secret: string; appName: string; publicUrl: URL | null }) {
  const db: Db = openDb(o.path);
  const auth = betterAuth({
    appName: o.appName,
    database: db,
    secret: o.secret,
    baseURL: o.publicUrl?.origin ?? "http://localhost",
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: MIN_PASSWORD, maxPasswordLength: 128 },
    session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
    advanced: { useSecureCookies: o.publicUrl?.protocol === "https:", cookiePrefix: o.appName.toLowerCase() },
    telemetry: { enabled: false },
    logger: { disabled: true },
  });
  await (await getMigrations(auth.options)).runMigrations();
  db.exec(`
    CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_by TEXT NOT NULL,
      created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT);
  `);
  const ctx = await auth.$context;
  const person = (r: Row | undefined): Person | null => (r ? { id: String(r.id), name: String(r.name), email: String(r.email) } : null);
  const byId = (id: string) => person(db.prepare('SELECT id, name, email FROM "user" WHERE id = ?').get(id) as Row | undefined);
  const byEmail = (email: string) => person(db.prepare('SELECT id, name, email FROM "user" WHERE email = ?').get(email.trim().toLowerCase()) as Row | undefined);
  const endSessions = (userId: string, except = "") => Number(db.prepare('DELETE FROM "session" WHERE "userId" = ? AND id <> ?').run(userId, except).changes);

  const hashOf = (userId: string): string => String((db.prepare('SELECT password FROM "account" WHERE "userId" = ? AND "providerId" = \'credential\'').get(userId) as Row | undefined)?.password ?? "");
  /** Writes a password's hash; with `was`, only in place of that one. */
  const store = (userId: string, hash: string, was = "") => Number(db.prepare(`UPDATE "account" SET password = ?, "updatedAt" = ? WHERE "userId" = ? AND "providerId" = 'credential' ${was ? "AND password = ?" : ""}`).run(hash, nowIso(), userId, ...(was ? [was] : [])).changes) > 0;

  const api = {
    db,
    byId,
    byEmail,
    count: () => Number((db.prepare('SELECT COUNT(*) n FROM "user"').get() as Row).n),
    list: () => (db.prepare('SELECT id, name, email FROM "user" ORDER BY "createdAt"').all() as Row[]).map((r) => person(r)!),

    /** Makes an account. The caller has already checked that this person was invited. */
    async create(d: { name: string; email: string; password: string }): Promise<Person> {
      if (byEmail(d.email)) throw new Refused("כבר יש חשבון עם המייל הזה. היכנסו אליו ואז פתחו שוב את הקישור", 409);
      const password = await ctx.password.hash(d.password);
      const taken = () => new Refused("כבר יש חשבון עם המייל הזה. היכנסו אליו ואז פתחו שוב את הקישור", 409);
      if (byEmail(d.email)) throw taken(); // made while the password was being hashed
      const u = await ctx.internalAdapter.createUser({ email: d.email, name: d.name, emailVerified: false }, { method: "email-password" }).catch((e: unknown) => { throw byEmail(d.email) ? taken() : e; });
      await ctx.internalAdapter.linkAccount({ userId: u.id, providerId: "credential", accountId: u.id, password });
      return { id: u.id, name: d.name, email: d.email };
    },

    /** The session cookies to set, or null when the email or password is wrong. */
    async signIn(email: string, password: string): Promise<string[] | null> {
      const id = byEmail(email)?.id ?? "", before = hashOf(id);
      const r = await auth.api.signInEmail({ body: { email: email.trim().toLowerCase(), password, rememberMe: true }, asResponse: true });
      if (!r.ok) return null;
      // The password was replaced while this one was being checked: the session it made ends before it is given.
      if (hashOf(id) !== before) { db.prepare('DELETE FROM "session" WHERE token = ?').run(((await r.json()) as { token: string }).token); return null; }
      return r.headers.getSetCookie();
    },
    async signOut(cookie: string): Promise<string[]> {
      const r = await auth.api.signOut({ headers: new Headers({ cookie }), asResponse: true });
      return r.headers.getSetCookie();
    },
    /** Who a request's cookie belongs to, and cookies to renew it with. */
    async sessionOf(cookie: string | undefined): Promise<{ session: Session; cookies: string[] } | null> {
      if (!cookie) return null;
      const r = await auth.api.getSession({ headers: new Headers({ cookie }), asResponse: true });
      const body = r.ok ? ((await r.json()) as { session: { id: string; createdAt: string }; user: Person } | null) : null;
      if (!body?.user) return null;
      return { session: { id: body.session.id, createdAt: body.session.createdAt, person: { id: body.user.id, name: body.user.name, email: body.user.email } }, cookies: r.headers.getSetCookie() };
    },
    /** The person's own change: ends their other sessions. False when `current` is wrong, or was replaced meanwhile. */
    async changePassword(userId: string, current: string, next: string, keep: string): Promise<boolean> {
      checkPassword(next);
      const was = hashOf(userId);
      if (!was || !(await ctx.password.verify({ hash: was, password: current }))) return false;
      const hash = await ctx.password.hash(next);
      if (!store(userId, hash, was)) return false; // a one-time link set another password while this ran: that one stays
      endSessions(userId, keep);
      return true;
    },
    rename(userId: string, name: string) {
      const n = cleanName(name);
      if (!n || n.length > 60) throw new Refused("צריך שם, עד 60 תווים");
      db.prepare('UPDATE "user" SET name = ? WHERE id = ?').run(n, userId);
    },
    endOtherSessions: (userId: string, keep: string) => endSessions(userId, keep),
    sessionCount: (userId: string) => Number((db.prepare('SELECT COUNT(*) n FROM "session" WHERE "userId" = ?').get(userId) as Row).n),

    /** A one-time link's secret for choosing a new password; valid a day, and making a new one cancels the last. */
    makeReset(userId: string, by: string): { token: string; expiresAt: string } {
      const token = secret("rst_"), expiresAt = daysFromNow(1);
      db.prepare("DELETE FROM password_resets WHERE user_id = ?").run(userId);
      db.prepare("INSERT INTO password_resets VALUES (?, ?, ?, ?, ?, NULL)").run(sha(token), userId, by, nowIso(), expiresAt);
      return { token, expiresAt };
    },
    resetFor(token: string): Person | null {
      const r = db.prepare("SELECT user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?").get(sha(token)) as Row | undefined;
      return r && !r.used_at && String(r.expires_at) > nowIso() ? byId(String(r.user_id)) : null;
    },
    async useReset(token: string, password: string): Promise<Person | null> {
      const p = api.resetFor(token);
      if (!p) return null;
      checkPassword(password);
      const hash = await ctx.password.hash(password);
      const used = db.prepare("UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(nowIso(), sha(token));
      if (!used.changes) return null;
      store(p.id, hash);
      endSessions(p.id);
      return p;
    },
    remove(userId: string) {
      db.prepare('DELETE FROM "session" WHERE "userId" = ?').run(userId);
      db.prepare('DELETE FROM "account" WHERE "userId" = ?').run(userId);
      db.prepare('DELETE FROM "user" WHERE id = ?').run(userId);
    },
  };
  return api;
}
export type Accounts = Awaited<ReturnType<typeof openAccounts>>;
