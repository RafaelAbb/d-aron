// A real server on a temporary folder and a free port, reached over HTTP like phones and agents reach it. The
// photos are drawn here, and the cleaning service is a stand-in unless a test asks for the real one.
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { afterAll } from "vitest";
import type { Weather } from "../src/core/words.ts";
import type { Cleaner, CutoutLimits } from "../src/server/closet/cutouts.ts";
import type { WeatherSource } from "../src/server/closet/weather.ts";
import { loadConfig, type Config } from "../src/server/config.ts";
import { setLog } from "../src/server/kit/log.ts";
import { strict } from "../src/server/route.ts";
import { startServer } from "../src/server/start.ts";

strict.replies = true; // every answer in every test is held to the contract
export const programs = fileURLToPath(new URL("../dist", import.meta.url));
export const PASSWORD = "correct horse battery";
export const TODAY = "2027-03-10";
export const logged: string[] = [];
setLog((s) => logged.push(s));

/** Makes everything that is nearly white clear: enough for photos drawn on a white ground. */
export const fakeCleaner: Cleaner = {
  name: "stand-in",
  async cut(photo) {
    const { data, info } = await sharp(photo).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 235 && data[i + 1]! > 235 && data[i + 2]! > 235) data[i + 3] = 0;
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  },
};
export const forecast = (min: number, max: number, rain = 0): Weather => ({ city: "חיפה", country: "ישראל", date: TODAY, hours: [{ hour: 6, temp: min, rain }, { hour: 14, temp: max, rain }], min, max, rain });
export const fakeWeather = (w: Weather | null): WeatherSource => ({ today: async (city) => w && { ...w, city }, cities: async (name) => (name === "חיפה" ? [{ name, country: "ישראל", region: "מחוז חיפה", lat: 32.8, lon: 35 }] : []) });

let tint = 0;
/** A photo of a "garment": a shape on white. Each seed gives another shape, so two are not taken for one. */
export async function photo(o: { seed?: number; color?: string; width?: number; height?: number; type?: "jpeg" | "png" | "webp"; gps?: boolean } = {}): Promise<Uint8Array> {
  const W = o.width ?? 600, H = o.height ?? 800, seed = o.seed ?? ++tint, spots = Array.from({ length: 14 }, (_, i) => { const r = Math.abs(Math.sin(seed * 97 + i * 13)), s = Math.abs(Math.sin(seed * 31 + i * 7)); return `<rect x="${W * (0.25 + r * 0.4)}" y="${H * (0.2 + s * 0.5)}" width="${W * 0.1}" height="${H * 0.09}" fill="${i % 2 ? "#111" : "#dcb"}"/>`; }).join("");
  const s = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#fff"/><rect x="${W * 0.2}" y="${H * 0.15}" width="${W * 0.6}" height="${H * 0.7}" rx="${W * 0.12}" fill="${o.color ?? "#345678"}"/>${spots}</svg>`));
  const made = o.gps ? s.withExif({ IFD0: { Make: "SecretPhone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "32/1 54/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "35/1 17/1 0/1" } }) : s;
  return new Uint8Array(await made.toFormat(o.type ?? "jpeg").toBuffer());
}

type Reply = { status: number; body: any; headers: Headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** One browser: its cookies, and requests as the site's own pages send them. */
export class Browser {
  cookies = new Map<string, string>();
  closet = "";
  base: string;
  constructor(base: string) { this.base = base; }
  async fetch(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const bytes = body instanceof Uint8Array;
    const r = await fetch(this.base + path, { method, redirect: "manual", headers: { origin: this.base, "sec-fetch-site": "same-origin", ...(this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}), ...(this.closet ? { "x-space": this.closet } : {}), ...(body === undefined ? {} : { "content-type": bytes ? "image/jpeg" : "application/json" }), ...headers }, body: body === undefined ? undefined : bytes ? body as BodyInit : typeof body === "string" ? body : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const k = c.slice(0, c.indexOf("=")), v = c.slice(c.indexOf("=") + 1).split(";")[0]!; if (v && !/max-age=0/i.test(c)) this.cookies.set(k, v); else this.cookies.delete(k); }
    return r;
  }
  async call(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Reply> {
    const r = await this.fetch(method, `/api/v1${path}`, body, headers), t = await r.text();
    let j: unknown = t;
    try { j = JSON.parse(t); } catch { /* not JSON */ }
    return { status: r.status, body: j, headers: r.headers };
  }
  /** The answer, when it must work. */
  async ok(method: string, path: string, body?: unknown) { const r = await this.call(method, path, body); if (r.status !== 200) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; }
}

/** An agent: calls tools on /mcp with its key. */
export function agent(base: string, key: string) {
  const rpc = async (method: string, params: unknown) => {
    const r = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as any, headers: r.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const raw = async (name: string, args: unknown = {}) => (await rpc("tools/call", { name, arguments: args })).body?.result;
  return { key, rpc, raw, tools: async () => ((await rpc("tools/list", {})).body.result.tools as { name: string }[]).map((t) => t.name),
    /** The tool's answer; a refusal comes back as { error }. */
    use: async (name: string, args: unknown = {}) => { const r = await raw(name, args), text = r?.content?.[0]?.text as string; return r?.isError ? { error: text } : JSON.parse(text); } };
}

export async function server(o: { config?: Partial<Config>; cleaner?: Cleaner; cleanerLimits?: Partial<CutoutLimits>; weather?: Weather | null; /** Instead of `weather`: a forecast that takes its time. */ slow?: () => Promise<Weather | null>; dataDir?: string; today?: () => string } = {}) {
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), "daron-test-"));
  const s = await startServer({ ...loadConfig({ DATA_DIR: dataDir }), ...o.config }, { programs, version: "0.0.0", cleaner: o.cleaner ?? fakeCleaner, cleanerLimits: o.cleanerLimits, weather: { ...fakeWeather(o.weather === undefined ? forecast(16, 21) : o.weather), ...(o.slow ? { today: o.slow } : {}) }, today: o.today ?? (() => TODAY) });
  const http = await new Promise<import("node:http").Server>((ok) => { const h = s.app.listen(0, "127.0.0.1", () => ok(h as never)) as never; });
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  let open = true;
  const stop = async () => { if (!open) return; open = false; http.closeAllConnections(); await new Promise((ok) => http.close(ok)); s.close(); };
  afterAll(async () => { await stop(); if (!o.dataDir) rmSync(dataDir, { recursive: true, force: true }); });
  return { ...s, base, dataDir, stop, browser: () => new Browser(base) };
}
export const SHIRT = { type: "top", subtype: "shirt", colors: ["white"], warmth: 2, dressiness: 3, styles: ["work", "casual"] };

/** A server whose owner is signed in, with ways to add clothes, people and agents. */
export async function closet(o: Parameters<typeof server>[0] = {}) {
  const s = await server(o), owner = s.browser();
  await owner.ok("POST", s.setupPath!, { name: "בעלים", email: "owner@example.com", password: PASSWORD });
  const me = await owner.ok("GET", "/me"), space = me.closets[0].id as string;
  const add = async (d: object = {}, p: Uint8Array | null = null, by = owner) => { const g = await by.ok("POST", "/garments", { ...SHIRT, ...("type" in d ? { subtype: "" } : {}), ...d }); await by.ok("PUT", `/garments/${g.id}/photo`, p ?? await photo()); return by.ok("PATCH", `/garments/${g.id}`, { state: "in" }); };
  const key = async (may: { edit?: boolean; photos?: boolean } = {}, by = owner) => { const k = await by.ok("POST", "/closet/agents", { name: "אג'נט" }); if (may.edit || may.photos) await by.ok("PATCH", `/closet/agents/${k.id}`, { edit: !!may.edit, photos: !!may.photos }); return { ...agent(s.base, k.key as string), id: k.id as string }; };
  const accept = async (link: string, name: string) => { const b = s.browser(); await b.ok("POST", new URL(link).pathname, { name, email: `${name}@example.com`, password: PASSWORD }); return b; };
  /** Someone who was invited to look, and someone with a closet of their own. */
  const guest = async (name = "guest") => accept((await owner.ok("POST", "/closet/invitations", { name })).link, name);
  const neighbour = async (name = "neighbour") => accept((await owner.ok("POST", "/admin/invitations", { name })).link, name);
  return { ...s, owner, me, space, add, key, guest, neighbour };
}
