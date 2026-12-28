// One way to write a route: its address, who may use it, what goes in and out, and what it does. The route is
// served from these words and described from them, so the description cannot say something else.
import express, { type ErrorHandler, type Request, type RequestHandler, type Response, type Router } from "express";
import { z } from "zod";
import { Problem } from "./contract.ts";
import { Refused } from "./kit/accounts.ts";
import { Busy } from "./closet/cutouts.ts";
import { answers, refuse, titleOf } from "./kit/http.ts";

export type Who = "anyone" | "person" | "closet" | "edit" | "owner" | "admin" | "link" | "edit-or-agent" | "look-or-agent";
export interface Route {
  method: "get" | "post" | "put" | "patch" | "delete";
  /** As Express writes it: /garments/:id */
  path: string;
  name: string; about: string; group: string; who: Who;
  body?: z.ZodType;
  /** The body is a photo and not JSON. */
  photo?: { limit: number; types: readonly string[] };
  query?: z.ZodObject;
  reply: z.ZodType | { media: string; about: string };
  /** Runs before a photo is read: whether one may be sent now. What it throws is the answer, and nothing was read. It gives the person whose photo it is. */
  before?(req: Request): string;
  /** What else it may answer, besides what its door may. */
  refuses?: number[];
  run(x: { req: Request; res: Response; body: never; query: never }): unknown;
}
/** Holds a route's own types together; nothing happens at run time. */
export function route<B extends z.ZodType = z.ZodUndefined, Q extends z.ZodObject = z.ZodObject<Record<never, never>>>(r: Omit<Route, "body" | "query" | "run"> & { body?: B; query?: Q; run(x: { req: Request; res: Response; body: z.output<B>; query: z.output<Q> }): unknown }): Route { return r as unknown as Route; }

/** What was wrong with a request, field by field. */
export class Invalid extends Refused {
  errors: { pointer: string; detail: string }[];
  constructor(e: z.ZodError) {
    super("חלק מהפרטים חסרים או לא תקינים", 422);
    this.errors = e.issues.slice(0, 20).map((i) => ({ pointer: `/${i.path.map(String).join("/")}`, detail: i.message }));
  }
}
const parse = <T extends z.ZodType>(s: T, v: unknown): z.output<T> => { const r = s.safeParse(v); if (!r.success) throw new Invalid(r.error); return r.data; };

/** Tests turn this on: an answer that is not what the contract says becomes an error. */
export const strict = { replies: false };

/**
 * A body has this long to arrive, and a photo has as long as the server lets any request take. A line that sends one
 * letter at a time is closed, so that many of them do not hold the server.
 */
const SOON = 15_000, waits = new WeakMap<Request, NodeJS.Timeout>();
export const inTime = (ms = SOON): RequestHandler => (req, _res, next) => {
  if (req.complete || req.method === "GET" || req.method === "HEAD") return next();
  const t = setTimeout(() => { if (!req.complete) req.destroy(); }, ms);
  waits.set(req, t);
  req.once("close", () => clearTimeout(t));
  next();
};

/** Large bodies stay in memory from their first byte until they were answered, so there are only a few at once: over the whole server, and for one person. */
const arriving: string[] = [], AT_ONCE = 6, EACH = 2;
export const large = (read: RequestHandler, who: (req: Request) => string): RequestHandler => (req, res, next) => {
  if (res.closed || res.destroyed || req.destroyed) return; // they left while it was being checked who they are: "close" was already heard, and a place taken now would never be given back
  const by = who(req);
  if (arriving.length >= AT_ONCE || arriving.filter((x) => x === by).length >= EACH) return next(new Busy("יש עכשיו הרבה תמונות בדרך. נסו שוב בעוד רגע", 503, 5));
  arriving.push(by);
  res.once("close", () => { arriving.splice(arriving.indexOf(by), 1); });
  clearTimeout(waits.get(req));
  read(req, res, next);
};

/** Who may come in: `from` looks only at where the request came from; `who` at the person, the agent or the link. */
export interface Door { from: RequestHandler[]; who: RequestHandler[]; /** Counted once for a request. */ pace?: RequestHandler[] }
/**
 * The steps of a route. Who is asking is always checked after the body arrived, right before the work, so nobody
 * finishes with a permission that ended while they were still sending. A photo is read only for someone who may send
 * one, so there the check comes twice.
 */
export function steps(r: Route, door: Door): RequestHandler[] {
  const refused: ErrorHandler = (e, _req, res, next) => (e instanceof Refused ? refuse(res, e.status, e.message, e as { retryAfter?: number }) : next(e));
  const whose = new WeakMap<Request, string>(), before: RequestHandler = (req, _res, next) => { try { whose.set(req, r.before?.(req) ?? ""); next(); } catch (e) { next(e); } };
  const read: RequestHandler[] = r.photo
    ? [...door.who, ...(door.pace ?? []), (req, _res, next) => next(r.photo!.types.includes((req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase()) ? undefined : new Refused("אפשר לשלוח JPEG, PNG או WebP", 415)), before, large(express.raw({ type: () => true, limit: r.photo.limit, inflate: false }), (req) => whose.get(req) ?? "")]
    : r.body ? [(req, _res, next) => next(req.header("content-type")?.toLowerCase().startsWith("application/json") ? undefined : new Refused("צריך לשלוח JSON", 415)), express.json({ limit: "64kb", inflate: false })] : [];
  return [...door.from, ...read, ...door.who, refused as unknown as RequestHandler, answers(async (req, res) => {
    const body = r.photo ? (Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)) : r.body ? parse(r.body, req.body) : undefined;
    const out = await r.run({ req, res, body: body as never, query: (r.query ? parse(r.query, req.query) : {}) as never });
    if (!(r.reply instanceof z.ZodType)) return undefined; // it sent a file itself
    if (strict.replies) { const c = r.reply.safeParse(out); if (!c.success) throw new Error(`the answer of ${r.name} is not what the contract says: ${c.error.message}`); }
    return out;
  })];
}
export function serve(router: Router, routes: Route[], door: (r: Route) => Door) { for (const r of routes) (router as unknown as Record<Route["method"], (path: string, ...h: RequestHandler[]) => void>)[r.method](r.path, ...steps(r, door(r))); }

// ----- the description -----
const DOORS: Record<Who, { security: Record<string, string[]>[]; refuses: number[] }> = {
  anyone: { security: [], refuses: [403, 429] }, link: { security: [], refuses: [403, 404, 429] },
  person: { security: [{ session: [] }], refuses: [401, 403] }, closet: { security: [{ session: [] }], refuses: [401, 403] }, edit: { security: [{ session: [] }], refuses: [401, 403] },
  owner: { security: [{ session: [] }], refuses: [401, 403] }, admin: { security: [{ session: [] }], refuses: [401, 403] },
  "edit-or-agent": { security: [{ session: [] }, { agentKey: [] }], refuses: [401, 403] }, "look-or-agent": { security: [{ session: [] }, { agentKey: [] }], refuses: [401, 403] },
};

export function describe(routes: Route[], o: { version: string; base: string; cookie: string }) {
  const schemas: Record<string, unknown> = {};
  /** A schema for the description; what has a name of its own is written once. */
  const shape = (s: z.ZodType, io: "input" | "output") => {
    const { $schema: _s, $defs, ...j } = z.toJSONSchema(s, { io, target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown> & { $defs?: Record<string, unknown> };
    const moved = (v: unknown): unknown => JSON.parse(JSON.stringify(v).replaceAll('"#/$defs/', '"#/components/schemas/'));
    for (const [k, v] of Object.entries($defs ?? {})) schemas[k] ??= moved(v);
    const id = (s.meta() as { id?: string } | undefined)?.id;
    if (id && !("$ref" in j)) { schemas[id] ??= moved(j); return { $ref: `#/components/schemas/${id}` }; }
    return moved(j);
  };
  const problem = (n: number) => ({ description: titleOf(n), content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } }, ...(n === 429 || n === 503 ? { headers: { "Retry-After": { description: "Seconds to wait", schema: { type: "integer" } } } } : {}) });
  shape(Problem, "output");
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const params = [...r.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
    const query = r.query ? Object.entries((shape(r.query, "input") as { properties?: Record<string, unknown> }).properties ?? {}).map(([name, schema]) => ({ name, in: "query", required: !(r.query!.shape[name] as z.ZodType).safeParse(undefined).success, schema })) : [];
    const space = ["closet", "edit", "owner", "edit-or-agent", "look-or-agent"].includes(r.who) && !r.path.includes(":closet") ? [{ name: "x-space", in: "header", required: false, description: "Which closet, for a person who has more than one. Without it, their first.", schema: { type: "string" } }] : [];
    const refuses = [...new Set([...DOORS[r.who].refuses, ...(r.body ? [400, 413, 415, 422] : []), ...(r.photo ? [400, 413, 415, 422, 503] : []), ...(r.query ? [422] : []), ...(space.length ? [503] : []), ...(r.refuses ?? []), 500])].sort();
    (paths[r.path.replace(/:(\w+)/g, "{$1}")] ??= {})[r.method] = {
      operationId: r.name, summary: r.about, tags: [r.group], security: DOORS[r.who].security, parameters: [...params, ...query, ...space],
      ...(r.photo ? { requestBody: { required: true, content: Object.fromEntries(r.photo.types.map((t) => [t, { schema: { type: "string", format: "binary" } }])) } } : r.body ? { requestBody: { required: true, content: { "application/json": { schema: shape(r.body, "input") } } } } : {}),
      responses: { 200: r.reply instanceof z.ZodType ? { description: "Done", content: { "application/json": { schema: shape(r.reply, "output") } } } : { description: r.reply.about, content: { [r.reply.media]: { schema: { type: "string", format: "binary" } } } }, ...Object.fromEntries(refuses.map((n) => [n, problem(n)])) },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "D-Aron", version: o.version, description: "A private digital closet. Errors are problem details (RFC 9457). Writes from a browser must come from the site itself.", license: { name: "PolyForm Noncommercial 1.0.0", url: "https://polyformproject.org/licenses/noncommercial/1.0.0/" } },
    servers: [{ url: o.base }], paths,
    components: { schemas, securitySchemes: { session: { type: "apiKey", in: "cookie", name: o.cookie, description: "A person who signed in on the site" }, agentKey: { type: "http", scheme: "bearer", description: "An agent's key or sign-in token, with the permission that the address asks for: editing, or pictures" } } },
  };
}
