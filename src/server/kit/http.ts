// Express checks shared by every route: who is asking, whether the request came from our own pages, and
// slowing down guesses. A person's session and an agent's key are checked by different functions, on
// different routes, so one can never stand in for the other.
import { ipKeyGenerator } from "express-rate-limit";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { Refused, type Accounts, type Session } from "./accounts.ts";
import type { Access, Agent, Level } from "./access.ts";
import { kind } from "./log.ts";
import type { OAuth } from "./oauth.ts";

export interface Who extends Session { space: string; level: Level; scopes: string[]; serverAdmin: boolean }
const people = new WeakMap<Request, Who | (Session & { space: "" })>();
const agents = new WeakMap<Request, Agent>();
export const agentOf = (req: Request): Agent => agents.get(req)!;
export const sessionOf = (req: Request): Session => people.get(req)!;
/** The signed-in person in their current space. */
export const whoOf = (req: Request): Who => people.get(req) as Who;

/** Counts failures per name (an address, an account); past `max` in the window, the name waits. */
export class Guesses {
  private hits = new Map<string, { n: number; since: number }>();
  private max: number;
  private ms: number;
  constructor(max = 20, ms = 10 * 60_000) { this.max = max; this.ms = ms; }
  blocked(...names: string[]): boolean {
    return names.some((k) => { const e = this.hits.get(k); return !!e && Date.now() - e.since <= this.ms && e.n >= this.max; });
  }
  fail(...names: string[]) {
    // Too many names: the oldest go, so that a flood of new ones does not set the others free.
    if (this.hits.size > 20_000) for (const k of this.hits.keys()) { this.hits.delete(k); if (this.hits.size <= 15_000) break; }
    for (const k of names) {
      const e = this.hits.get(k);
      if (!e || Date.now() - e.since > this.ms) this.hits.set(k, { n: 1, since: Date.now() }); else e.n++;
    }
  }
  clear(name: string) { this.hits.delete(name); }
  /** Takes back one that turned out right. */
  forgive(name: string) { const e = this.hits.get(name); if (e && --e.n <= 0) this.hits.delete(name); }
}

/** Who sent a request, for counting: an IPv6 home or phone holds a whole /64, so that counts as one. */
export const addressOf = (req: Request): string => { const ip = req.ip ?? "?"; return ip.includes(":") ? ipKeyGenerator(ip, 64) : ip; };

const TITLES: Record<number, string> = { 400: "Bad request", 401: "Not signed in", 403: "Not allowed", 404: "Not found", 409: "It does not fit the state of things", 413: "Too large", 415: "Not a type this address takes", 422: "Something in it is missing or wrong", 429: "Too many tries", 500: "The server failed", 503: "Busy, or not available", 504: "It took too long" };
export const titleOf = (status: number) => TITLES[status] ?? "Refused";
/** Every refusal has one form: problem details (RFC 9457), with `detail` in words a person can read. */
export const refuse = (res: Response, status: number, detail: string, more: { errors?: unknown; retryAfter?: number } = {}) => {
  if (more.retryAfter) res.set("retry-after", String(more.retryAfter)); else if (status === 429) res.set("retry-after", "600");
  res.status(status).set("cache-control", "no-store").type("application/problem+json").send(JSON.stringify({ type: "about:blank", title: titleOf(status), status, detail, ...(more.errors ? { errors: more.errors } : {}) }));
};

/** Turns a thrown refusal into its answer; anything else is logged by the caller and answered plainly. */
export const answers = (fn: (req: Request, res: Response) => unknown): RequestHandler => async (req, res) => {
  try {
    const r = await fn(req, res);
    if (!res.headersSent && r !== undefined) res.set("cache-control", "no-store").json(r);
  } catch (e) {
    if (res.headersSent) return;
    if (e instanceof Refused) return refuse(res, e.status, e.message, e as { errors?: unknown; retryAfter?: number });
    console.error(`request failed: ${req.method} ${req.path.replace(/[A-Za-z0-9_-]{20,}/g, "…")}: ${kind(e)}`);
    refuse(res, 500, "משהו השתבש בשרת");
  }
};

/** A page of another site makes no request here, not even one that only reads: it could use up its visitor's tries. */
export const uninvited: RequestHandler = (req, res, next) => (["cross-site", "same-site"].includes(req.header("sec-fetch-site") ?? "") ? refuse(res, 403, "הבקשה לא הגיעה מהאתר") : next());

/** Writes only from the server's own pages: the browser says where a request came from, and it must be here. */
export const sameOrigin = (publicUrl: URL | null): RequestHandler => (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD") return uninvited(req, res, next);
  const site = req.header("sec-fetch-site"), origin = req.header("origin");
  const host = (() => { try { return origin ? new URL(origin).host : ""; } catch { return "?"; } })();
  const ours = host ? host === req.get("host") || host === publicUrl?.host : site === "same-origin";
  if (!ours || (site && site !== "same-origin")) return refuse(res, 403, "הבקשה לא הגיעה מהאתר");
  next();
};

export function checks(o: { accounts: Accounts; access: Access; oauth: OAuth; challenge(res: Response, error?: string): void }) {
  const guesses = new Guesses();
  const signedIn: RequestHandler = async (req, res, next) => {
    try {
      const s = await o.accounts.sessionOf(req.header("cookie"));
      if (!s) return refuse(res, 401, "צריך להיכנס לחשבון");
      for (const c of s.cookies) res.append("set-cookie", c);
      people.set(req, { ...s.session, space: "" });
      next();
    } catch (e) { next(e); }
  };
  /** The space a person works in: the one the page names, else their first. */
  const inSpace: RequestHandler = (req, res, next) => {
    const s = sessionOf(req), mine = o.access.spacesOf(s.person.id);
    const asked = req.header("x-space") ?? "";
    const sp = asked ? mine.find((x) => x.id === asked) : mine[0];
    if (!sp) return refuse(res, 403, asked ? "אין לך גישה לארון הזה" : "החשבון הזה עוד לא שייך לאף ארון. צריך הזמנה");
    people.set(req, { ...s, space: sp.id, level: sp.level, scopes: o.access.scopesOf(sp.level), serverAdmin: o.access.isServerAdmin(s.person.id) });
    next();
  };
  const need = (scope: string): RequestHandler => (req, res, next) => (whoOf(req).scopes.includes(scope) ? next() : refuse(res, 403, "אין לך הרשאה לזה בארון הזה"));
  const manages: RequestHandler = (req, res, next) => (whoOf(req).level === "manage" ? next() : refuse(res, 403, "רק הבעלים של הארון יכולים לעשות את זה"));
  const serverAdmin: RequestHandler = (req, res, next) => (o.access.isServerAdmin(sessionOf(req).person.id) ? next() : refuse(res, 403, "רק מנהל השרת יכול לעשות את זה"));

  /** An AI app on /mcp: an agent key or a sign-in token in the Authorization header. Cookies count for nothing here. */
  const agent: RequestHandler = (req, res, next: NextFunction) => {
    const ip = addressOf(req), h = req.header("authorization") ?? "";
    const cred = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
    const { agent: a, expired } = cred ? o.oauth.isToken(cred) ? o.oauth.verify(cred) : { agent: o.access.agentByKey(cred), expired: false } : { agent: null, expired: false };
    if (a) { agents.set(req, a); return next(); }
    o.challenge(res, cred ? "invalid_token" : undefined);
    if (expired) return refuse(res, 401, "The access token expired");
    if (guesses.blocked(ip)) return refuse(res, 429, "Too many failed attempts. Try again in a few minutes.");
    if (cred) guesses.fail(ip);
    refuse(res, 401, "Missing, unknown, expired or revoked agent key");
  };
  return { signedIn, inSpace, need, manages, serverAdmin, agent };
}
