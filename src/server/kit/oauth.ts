// Sign-in for AI apps that connect with OAuth instead of a key (OAuth 2.1: authorization code with PKCE,
// dynamic client registration), on the MCP SDK's authorization server: the SDK serves the metadata,
// registration, token and revocation endpoints and checks PKCE; this file stores clients, codes and tokens.
//
// A person who is signed in to the site approves on a page of the site, and picks what it may do: looking only,
// unless they turn on more. That makes an agent key of theirs, listed and removable in their
// settings; every token points at that key, so removing it, or taking the person out, stops the app at once.
import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import type { OAuthServerProvider, AuthorizationParams } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { OAuthClientInformationFull, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { InvalidClientMetadataError, InvalidGrantError, InvalidTargetError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import express, { type RequestHandler, type Response } from "express";
import { Refused, UNSEEN, type Accounts, type Person } from "./accounts.ts";
import type { Access, Agent } from "./access.ts";
import { sha, secret, type Row } from "./db.ts";
import { log } from "./log.ts";

const ACCESS_TTL = 3600, REFRESH_TTL = 90 * 24 * 3600, CODE_TTL = 300, PENDING_TTL = 900; // seconds
const LOCAL = ["localhost", "127.0.0.1", "[::1]"], MOST_CLIENTS = 500;
const nowS = () => Math.floor(Date.now() / 1000);

export interface OAuth {
  router: RequestHandler;
  metadataUrl: string;
  isToken(s: string): boolean;
  verify(token: string): { agent: Agent | null; expired: boolean };
  /** A waiting connection, for the approval page. */
  pending(id: string): { app: string; returnsTo: string } | null;
  /** The person's answer; gives the address that takes them back to the app. */
  decide(id: string, person: Person, answer: { allow: boolean; space?: string; /** Chosen one by one; what the person may not give is left out. */ scopes?: string[] }): string;
}

export function setupOAuth(accounts: Accounts, access: Access, publicUrl: URL, o: { resourceName: string; scopes: readonly string[] }): OAuth {
  const { db } = accounts;
  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clients (client_id TEXT PRIMARY KEY, info TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_pending (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, params TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_codes (code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, key_id TEXT NOT NULL, challenge TEXT NOT NULL, redirect_uri TEXT NOT NULL, resource TEXT, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS oauth_tokens (token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client_id TEXT NOT NULL, key_id TEXT NOT NULL, resource TEXT, expires_at INTEGER NOT NULL, revoked_at INTEGER, created_at INTEGER NOT NULL);
  `);
  const one = (sql: string, ...a: (string | number | null)[]) => db.prepare(sql).get(...a) as Row | undefined;
  const run = (sql: string, ...a: (string | number | null)[]) => Number(db.prepare(sql).run(...a).changes);
  const sweep = () => {
    run("DELETE FROM oauth_pending WHERE expires_at < ?", nowS());
    run("DELETE FROM oauth_codes WHERE expires_at < ?", nowS());
    run("DELETE FROM oauth_tokens WHERE expires_at < ?", nowS() - 7 * 24 * 3600);
    // An app that registered and that nobody approved within a day, or that everyone disconnected, is forgotten.
    for (const { client_id: id } of db.prepare("SELECT client_id FROM oauth_clients WHERE created_at < ?").all(nowS() - 24 * 3600) as { client_id: string }[]) if (!access.clientInUse(id)) run("DELETE FROM oauth_clients WHERE client_id = ?", id);
  };
  const mcpUrl = new URL("/mcp", publicUrl.origin);
  const clientsStore: OAuthRegisteredClientsStore = {
    getClient(id) {
      const r = one("SELECT info FROM oauth_clients WHERE client_id = ?", id);
      return r ? (JSON.parse(String(r.info)) as OAuthClientInformationFull) : undefined;
    },
    registerClient(c) {
      // Codes go back over https only, but for an app on the person's own machine, or one that owns its own scheme.
      const back = (c.redirect_uris ?? []).map(String);
      if (!back.length || back.length > 5 || back.some((u) => u.length > 500)) throw new InvalidClientMetadataError("redirect_uris: one to five addresses, each up to 500 characters");
      for (const u of back) {
        const url = new URL(u);
        if (url.protocol === "https:" ? url.username || url.password : url.protocol === "http:" ? !LOCAL.includes(url.hostname) : !/^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+:$/.test(url.protocol)) throw new InvalidClientMetadataError("redirect_uris must use https, http on localhost, or a private scheme with a dot in it (RFC 8252)");
      }
      sweep();
      // Full: the oldest one that nobody approved makes room, so that empty registrations keep no real app out.
      if (Number(one("SELECT COUNT(*) n FROM oauth_clients")!.n) >= MOST_CLIENTS) {
        const idle = (db.prepare("SELECT client_id FROM oauth_clients ORDER BY created_at").all() as { client_id: string }[]).find((x) => !access.clientInUse(x.client_id));
        if (!idle) throw new InvalidClientMetadataError("Too many apps are connected to this server");
        run("DELETE FROM oauth_clients WHERE client_id = ?", idle.client_id);
      }
      // Only what is needed is kept. Every client is a public one (PKCE stands in for a secret), so there is no secret to keep.
      const full = { client_id: secret("client_", 16), client_id_issued_at: nowS(), client_name: String(c.client_name ?? "").slice(0, 100), redirect_uris: back, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" } as OAuthClientInformationFull;
      run("INSERT INTO oauth_clients VALUES (?, ?, ?)", full.client_id, JSON.stringify(full), nowS());
      log("sign-in: an app registered");
      return full;
    },
  };
  const issue = (client: string, key: string, resource: string | null): OAuthTokens => {
    const at = secret("oat_"), rt = secret("ort_");
    run("INSERT INTO oauth_tokens VALUES (?, 'access', ?, ?, ?, ?, NULL, ?)", sha(at), client, key, resource, nowS() + ACCESS_TTL, nowS());
    run("INSERT INTO oauth_tokens VALUES (?, 'refresh', ?, ?, ?, ?, NULL, ?)", sha(rt), client, key, resource, nowS() + REFRESH_TTL, nowS());
    return { access_token: at, token_type: "bearer", expires_in: ACCESS_TTL, refresh_token: rt, scope: (access.agentById(key)?.scopes ?? []).join(" ") };
  };
  const sameResource = (a: unknown, b: URL | undefined) => here(b?.href) && (!a || !b || String(a).replace(/\/$/, "") === b.href.replace(/\/$/, ""));
  /** A token is good here only: one asked for another server is not given, and not taken. */
  const here = (r: unknown) => !r || [mcpUrl.href, publicUrl.origin].includes(String(r).replace(/\/$/, ""));
  const isToken = (s: string) => s.startsWith("oat_") && s.length < 200;
  const verify: OAuth["verify"] = (t) => {
    const r = one("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'", sha(t));
    if (!r || r.revoked_at || !here(r.resource)) return { agent: null, expired: false };
    if (Number(r.expires_at) < nowS()) return { agent: null, expired: true };
    return { agent: access.agentById(String(r.key_id)), expired: false };
  };

  const endConnection = (key: string) => { access.endKey(key); run("UPDATE oauth_tokens SET revoked_at = ? WHERE key_id = ? AND revoked_at IS NULL", nowS(), key); };

  const provider: OAuthServerProvider = {
    clientsStore,
    async authorize(client, params: AuthorizationParams, res) {
      sweep();
      if (!here(params.resource?.href)) throw new InvalidTargetError("This server gives access to itself only");
      const id = secret("", 24);
      run("INSERT INTO oauth_pending VALUES (?, ?, ?, ?)", id, client.client_id, JSON.stringify({ ...params, resource: params.resource?.href ?? null }), nowS() + PENDING_TTL);
      (res as unknown as Response).redirect(302, `/connect/${id}`);
    },
    async challengeForAuthorizationCode(client, code) {
      const r = one("SELECT * FROM oauth_codes WHERE code_hash = ?", sha(code));
      if (!r || r.client_id !== client.client_id || Number(r.expires_at) < nowS()) throw new InvalidGrantError("Invalid or expired authorization code");
      // A code that comes back a second time may have been copied: what the first one gave stops too.
      if (!r.challenge) { endConnection(String(r.key_id)); throw new InvalidGrantError("This code was already used"); }
      return String(r.challenge);
    },
    async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource) {
      const r = one("SELECT * FROM oauth_codes WHERE code_hash = ?", sha(code));
      run("UPDATE oauth_codes SET challenge = '' WHERE code_hash = ?", sha(code)); // a code works once
      if (r && !r.challenge && r.client_id === client.client_id) endConnection(String(r.key_id)); // two at the same moment
      if (!r || !r.challenge || r.client_id !== client.client_id || Number(r.expires_at) < nowS()) throw new InvalidGrantError("Invalid or expired authorization code");
      if (redirectUri && redirectUri !== r.redirect_uri) throw new InvalidGrantError("redirect_uri does not match");
      if (!sameResource(r.resource, resource)) throw new InvalidGrantError("resource does not match");
      if (!access.agentById(String(r.key_id))) throw new InvalidGrantError("The access was removed");
      return issue(client.client_id, String(r.key_id), r.resource as string | null);
    },
    async exchangeRefreshToken(client, refreshToken, _scopes, resource) {
      const r = one("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'", sha(refreshToken));
      if (!r || r.client_id !== client.client_id || Number(r.expires_at) < nowS()) throw new InvalidGrantError("Invalid or expired refresh token");
      if (!sameResource(r.resource, resource)) throw new InvalidGrantError("resource does not match");
      // Each refresh token works once. One that comes back a second time may have been copied: the connection stops.
      if (r.revoked_at) { endConnection(String(r.key_id)); throw new InvalidGrantError("This refresh token was already used"); }
      if (!access.agentById(String(r.key_id))) throw new InvalidGrantError("The access was removed");
      run("UPDATE oauth_tokens SET revoked_at = ? WHERE token_hash = ?", nowS(), sha(refreshToken));
      return issue(client.client_id, String(r.key_id), r.resource as string | null);
    },
    async verifyAccessToken(t) {
      const { agent } = verify(t);
      if (!agent) throw new InvalidTokenError("Invalid token");
      return { token: t, clientId: "", scopes: agent.scopes };
    },
    async revokeToken(client, req) {
      // Either of its tokens ends the whole connection, the short token included.
      const r = one("SELECT key_id FROM oauth_tokens WHERE token_hash = ? AND client_id = ?", sha(req.token), client.client_id);
      if (r) endConnection(String(r.key_id));
    },
  };

  const waiting = (id: string) => {
    sweep();
    const r = one("SELECT * FROM oauth_pending WHERE id = ?", id);
    const client = r && (clientsStore.getClient(String(r.client_id)) as OAuthClientInformationFull | undefined);
    return r && client ? { client, params: JSON.parse(String(r.params)) as { state?: string; redirectUri: string; codeChallenge: string; resource: string | null } } : null;
  };
  const appName = (c: OAuthClientInformationFull) => String(c.client_name ?? "").replace(UNSEEN, "").replace(/[<>]/g, "").trim().slice(0, 50) || "אפליקציית AI";

  /** Where an approval goes back to, so that nobody takes one kind of address for another. */
  const returnsTo = (u: string) => { const x = new URL(u); return x.protocol === "https:" ? x.host : LOCAL.includes(x.hostname) ? `אפליקציה במכשיר הזה (${x.host})` : `אפליקציה במכשיר הזה (${x.protocol})`; };

  const router = express.Router();
  // A request to approve that is not whole gets its answer here. Nobody is sent on to an app's address before a person answered.
  router.all("/authorize", express.urlencoded({ extended: false, limit: "16kb", inflate: false }), (req, res, next) => {
    // Read from the same place as the step after this one, which turns to the app's address with whatever it finds wrong.
    const q = ((req.method === "POST" ? req.body : req.query) ?? {}) as Record<string, unknown>, text = (k: string) => (typeof q[k] === "string" ? q[k] as string : "");
    const twice = Object.values(q).some((v) => typeof v !== "string");
    const c = clientsStore.getClient(text("client_id")) as OAuthClientInformationFull | undefined, target = text("resource");
    if (twice || !["GET", "POST"].includes(req.method ?? "") || !c || !c.redirect_uris.map(String).includes(text("redirect_uri")) || text("response_type") !== "code" || text("code_challenge_method") !== "S256" || !/^[\w.~-]{43,128}$/.test(text("code_challenge")) || !here(target) || text("state").length > 1000 || text("scope").length > 1000)
      return void res.status(400).set({ "cache-control": "no-store", "x-content-type-options": "nosniff" }).type("text/plain; charset=utf-8").send("The app sent a request that is not whole. Go back to it and connect again.");
    next();
  });
  router.use(mcpAuthRouter({
    provider, issuerUrl: new URL(publicUrl.origin), resourceServerUrl: mcpUrl, scopesSupported: [...o.scopes], resourceName: o.resourceName,
    clientRegistrationOptions: { clientSecretExpirySeconds: 0 },
  }) as unknown as RequestHandler);
  // The same resource metadata at the root path too, for apps that look there first.
  router.get("/.well-known/oauth-protected-resource", (_req, res) => {
    res.set("cache-control", "max-age=3600").json({ resource: mcpUrl.href, authorization_servers: [new URL(publicUrl.origin).href], scopes_supported: o.scopes, resource_name: o.resourceName });
  });

  return {
    router, isToken, verify,
    metadataUrl: new URL("/.well-known/oauth-protected-resource/mcp", publicUrl.origin).href,
    pending(id) {
      const p = waiting(id);
      return p ? { app: appName(p.client), returnsTo: returnsTo(p.params.redirectUri) } : null;
    },
    decide(id, person, answer) {
      const p = waiting(id);
      if (!p) throw new Refused("הבקשה פגה. חזרו לאפליקציה והתחילו את החיבור מחדש", 404);
      const back = (q: Record<string, string>) => {
        const u = new URL(p.params.redirectUri);
        for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
        if (p.params.state) u.searchParams.set("state", p.params.state);
        return u.href;
      };
      if (!answer.allow) { run("DELETE FROM oauth_pending WHERE id = ?", id); return back({ error: "access_denied", error_description: "The person declined" }); }
      const sp = answer.space ?? access.spacesOf(person.id)[0]?.id ?? "";
      if (!access.spacesOf(person.id).some((s) => s.id === sp)) throw new Refused("אין לך גישה לארון הזה", 403);
      const { client } = p;
      access.revokeClientKeys(person.id, sp, client.client_id);
      const key = access.makeKey(person, sp, { name: appName(client), scopes: answer.scopes ?? [], client: client.client_id });
      const code = secret("oac_");
      run("DELETE FROM oauth_pending WHERE id = ?", id);
      run("INSERT INTO oauth_codes VALUES (?, ?, ?, ?, ?, ?, ?)", sha(code), client.client_id, key.id, p.params.codeChallenge, p.params.redirectUri, p.params.resource, nowS() + CODE_TTL);
      log("sign-in: a person approved an app");
      return back({ code });
    },
  };
}

/** Without a public address there is no sign-in for apps; keys still work. */
export const noOAuth: OAuth = {
  router: (_req, _res, next) => next(), metadataUrl: "", isToken: () => false, verify: () => ({ agent: null, expired: false }), pending: () => null,
  decide: () => { throw new Refused("הכניסה לאפליקציות כבויה בשרת הזה", 404); },
};
