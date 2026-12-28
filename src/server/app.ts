// The server's addresses. Three kinds of callers, three doors:
//   people   the site's pages and /api/v1, with a session cookie
//   agents   /mcp, with an agent key or a sign-in token; the one address of the API they may also use is /cutouts
//   a link   /api/v1/uploads/<token>, which takes one photo for one garment and shows nothing else
import express, { type ErrorHandler, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { apiRoutes } from "./api.ts";
import type { Assets } from "./assets.ts";
import { choiceCard, type Asker, type CardArt } from "./closet/card.ts";
import type { Closet } from "./closet/closet.ts";
import type { Cutouts } from "./closet/cutouts.ts";
import type { WeatherSource } from "./closet/weather.ts";
import type { Config } from "./config.ts";
import type { Accounts } from "./kit/accounts.ts";
import type { Access } from "./kit/access.ts";
import { agentOf, checks, Guesses, refuse, sameOrigin, uninvited } from "./kit/http.ts";
import { Refused } from "./kit/accounts.ts";
import { kind } from "./kit/log.ts";
import type { OAuth } from "./kit/oauth.ts";
import { buildMcp } from "./mcp.ts";
import { describe, inTime, large, serve, type Door, type Route } from "./route.ts";
import { uploadLinks } from "./uploads.ts";

export interface AppParts { art: CardArt; config: Config; accounts: Accounts; access: Access; oauth: OAuth; assets: Assets; closets: { of(space: string): Closet; close(space: string): void }; cutouts: Cutouts; weather: WeatherSource; today: () => string; version: string }
export const BASE = "/api/v1";

/** Whose choice and days a closet shows: its owner's. */
export const ownerOf = (access: Access, space: string): string => access.members(space).find((m) => m.level === "manage")?.id ?? "";

export function createApp(p: AppParts) {
  const { config, accounts, access, oauth, assets } = p;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.proxies); // 0: a forwarded address counts for nothing
  const origin = (req: Request) => config.publicUrl?.origin ?? `${req.protocol}://${req.get("host")}`;
  const { signedIn, inSpace, need, manages, serverAdmin, agent } = checks({ accounts, access, oauth, challenge: (res, error) => {
    if (oauth.metadataUrl) res.set("WWW-Authenticate", ["Bearer", `resource_metadata="${oauth.metadataUrl}"${error ? `, error="${error}"` : ""}`].join(" "));
  } });
  app.use((_req: Request, res: Response, next: NextFunction) => { res.set("x-content-type-options", "nosniff"); if (config.publicUrl?.protocol === "https:") res.set("strict-transport-security", "max-age=31536000"); next(); });
  app.use(inTime());

  // ----- pages and files -----
  const pageHeaders = {
    "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "referrer-policy": "no-referrer", "permissions-policy": "camera=(self), geolocation=(), microphone=(), payment=()", "cache-control": "no-cache", "x-robots-tag": "noindex, nofollow", "cross-origin-opener-policy": "same-origin", "cross-origin-resource-policy": "same-origin",
  };
  const page: RequestHandler = (_req, res) => void res.set({ ...pageHeaders, "content-type": "text/html; charset=utf-8" }).send(assets.page);
  app.get("/health", (_req, res) => void res.json({ status: "ok" }));
  app.get("/robots.txt", (_req, res) => void res.type("text/plain").send("User-agent: *\nDisallow: /\n"));
  app.get(["/", "/closet", "/add", "/settings", "/sign-in", "/invite/:token", "/setup/:token", "/reset/:token", "/connect/:id", "/upload/:token"], page);
  app.get("/assets/:version/:file", (req, res) => {
    const f = req.params.version === assets.version ? assets.files.get(req.params.file!) : undefined;
    if (!f) return void res.status(404).end();
    res.set({ "content-type": f.type, "cache-control": "public, max-age=31536000, immutable" }).send(f.body);
  });
  app.get("/icon-:size.png", (req, res) => { const f = assets.icons.get(req.path); if (!f) return void res.status(404).end(); res.set({ "content-type": f.type, "cache-control": "public, max-age=86400" }).send(f.body); });
  app.get("/manifest.webmanifest", (_req, res) => void res.set({ "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" }).send(assets.manifest));

  // ----- agents -----
  app.use(oauth.router);
  const calls = new Guesses(240, 60_000);
  /** An agent that calls without end is slowed down; the site keeps working. Counted by person, however many keys they made. */
  const agentPace: RequestHandler = (req, res, next) => { const k = agentOf(req).person.id; if (calls.blocked(k)) return refuse(res, 429, "Too many calls. Try again in a minute.", { retryAfter: 60 }); calls.fail(k); next(); };
  const photosIn = new Guesses(40);
  /** How many photos one person has cleaned, by any way in: the site, a link or an agent. */
  const mayClean = (person: string) => { if (photosIn.blocked(person)) throw new Refused("הרבה תמונות בזמן קצר. אפשר להמשיך בעוד כמה דקות", 429); photosIn.fail(person); return person; };
  const picturesOut = new Guesses(60);
  const mayLook = (person: string) => { if (picturesOut.blocked(person)) throw new Refused("Many pictures in a short time. Choose from the text, or go on in a few minutes", 429); picturesOut.fail(person); };
  /** For the line of drawings: they are still there, and what they may do is still what it was when they asked. */
  const asker = (res: Response, space: string, person: string, key?: string): Asker => { const level = access.levelOf(space, person); return { person, still: () => { if (res.closed || res.destroyed) throw new Refused("They left", 499); if (access.levelOf(space, person) !== level || (key && !access.agentById(key)?.scopes.includes("photos"))) throw new Refused("אין יותר הרשאה לתמונות", 403); } }; };
  /** Whose set a picture shows, and whether with the weather: whoever was only invited to look does not see the owner's city. */
  const cardFor = (space: string, person: string) => { const level = access.levelOf(space, person), guest = level !== "manage" && level !== "edit", closet = p.closets.of(space), owner = ownerOf(access, space); return { person: guest ? owner : person, owner: accounts.byId(owner)?.name ?? "", date: p.today(), ...(guest ? {} : { weather: () => p.weather.today(closet.store.preferences().city) }) }; };
  /** A link for a photo is worth what its agent may still do. */
  const uploads = uploadLinks((u) => access.agentById(u.key)?.scopes.includes("edit") ?? false);
  // Pages of other sites have no business here, whatever key they hold.
  const noOtherSite: RequestHandler = (req, res, next) => { const o = req.header("origin"); if (o && o !== origin(req)) return refuse(res, 403, "Requests from other sites are not taken"); next(); };
  const short = express.json({ limit: "256kb", inflate: false }), long = large(express.json({ limit: "22mb", inflate: false }), (req) => agentOf(req).person.id);
  /** Only an agent that may add clothes sends photos, so only it may send a long request. */
  const body: RequestHandler = (req, res, next) => (agentOf(req).scopes.includes("edit") && !(Number(req.header("content-length")) <= 256 * 1024) ? long : short)(req, res, next);
  app.post("/mcp", noOtherSite, agent, agentPace, body, agent, async (req, res) => {
    if (Array.isArray(req.body)) return refuse(res, 400, "One call in each request");
    const a = agentOf(req), level = access.levelOf(a.space, a.person.id), guest = level !== "manage" && level !== "edit";
    try {
      const server = buildMcp({ agent: a, closet: p.closets.of(a.space), person: guest ? ownerOf(access, a.space) : a.person.id, guest, weather: p.weather, uploads, mayClean: () => { mayClean(a.person.id); }, mayLook: () => mayLook(a.person.id), asker: asker(res, a.space, a.person.id, a.keyId), card: (by) => choiceCard(p.art, p.closets.of(a.space), by, cardFor(a.space, a.person.id)), still: () => { if (!access.agentById(a.keyId)?.scopes.includes("edit")) throw new Refused("This agent was disconnected", 403); }, site: origin(req), version: p.version, today: p.today() });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => { void transport.close(); void server.close(); });
      await server.connect(transport as never);
      await transport.handleRequest(req, res, req.body);
    } catch (e) { if (e instanceof Refused) return refuse(res, e.status, e.message); console.error(`mcp failed: ${kind(e)}`); if (!res.headersSent) refuse(res, 500, "The server failed on this request"); }
  });
  for (const m of ["get", "delete"] as const) app[m]("/mcp", (_req: Request, res: Response) => void res.status(405).set("Allow", "POST").end());

  // ----- the API -----
  const api = express.Router(), ours = sameOrigin(config.publicUrl), routes = apiRoutes({ ...p, origin, uploads, mayClean, card: (res, space, person, key) => { mayLook(person); return choiceCard(p.art, p.closets.of(space), asker(res, space, person, key), cardFor(space, person)); } });
  const bearer = (req: Request) => (req.header("authorization") ?? "").startsWith("Bearer ");
  const either = (a: RequestHandler, b: RequestHandler): RequestHandler => (req, res, next) => (bearer(req) ? a : b)(req, res, next);
  const mayEdit: RequestHandler = (req, res, next) => (agentOf(req).scopes.includes("edit") ? next() : refuse(res, 403, "This key may only look"));
  const mayPicture: RequestHandler = (req, res, next) => (agentOf(req).scopes.includes("photos") ? next() : refuse(res, 403, "This key may not get pictures. Its owner turns them on in the settings"));
  const door = (from: RequestHandler[], who: RequestHandler[] = []): Door => ({ from, who });
  const doors: Record<Route["who"], Door> = {
    anyone: door([ours]), link: door([uninvited]), person: door([ours], [signedIn]), closet: door([ours], [signedIn, inSpace]), edit: door([ours], [signedIn, inSpace, need("edit")]), owner: door([ours], [signedIn, inSpace, manages]), admin: door([ours], [signedIn, serverAdmin]),
    "look-or-agent": { from: [either(noOtherSite, ours)], who: [either(agent, signedIn), either(agentPace, inSpace), either(mayPicture, (_q, _s, next) => next())] },
    "edit-or-agent": { from: [either(noOtherSite, ours)], who: [either(agent, signedIn), either(mayEdit, inSpace), either((_q, _s, next) => next(), need("edit"))], pace: [either(agentPace, (_q, _s, next) => next())] },
  };
  serve(api, routes, (r) => doors[r.who]);
  const description = JSON.stringify(describe(routes, { version: p.version, base: BASE, cookie: `${config.publicUrl?.protocol === "https:" ? "__Secure-" : ""}daron.session_token` }));
  api.get("/openapi.json", (_req: Request, res: Response) => void res.set({ "cache-control": "public, max-age=300" }).type("application/json").send(description));
  api.use((_req: Request, res: Response) => refuse(res, 404, "אין כתובת כזו"));
  app.use(BASE, api);

  app.use((_req: Request, res: Response) => void res.status(404).set({ ...pageHeaders, "content-type": "text/html; charset=utf-8" }).send('<!doctype html><html dir="rtl" lang="he"><meta charset="utf-8"><title>D-Aron</title><p>אין דף כזה. <a href="/">לארון</a></p></html>'));
  const lastResort: ErrorHandler = (e, _req, res, _next: NextFunction) => {
    if (e instanceof Refused) return refuse(res, e.status, e.message);
    const x = e as { status?: number }, status = Number(x.status) || 500;
    if (status >= 500) console.error(`request failed: ${kind(e)}`);
    if (!res.headersSent) refuse(res, status, status === 413 ? "הבקשה גדולה מדי" : status === 415 ? "אפשר לשלוח כאן רק את סוג התוכן שכתוב בתיאור של הכתובת" : status < 500 ? "בקשה לא תקינה" : "משהו השתבש בשרת");
  };
  app.use(lastResort);
  return app;
}
