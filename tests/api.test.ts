// The API as others meet it: its description, the cleaning address, and the form of its refusals.
import { existsSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { cutouts, isnet } from "../src/server/closet/cutouts.ts";
import { readPhoto } from "../src/server/closet/photos.ts";
import { closet, photo, programs, SHIRT } from "./helpers.ts";

let s: Awaited<ReturnType<typeof closet>>, doc: any; // eslint-disable-line @typescript-eslint/no-explicit-any
beforeAll(async () => { s = await closet(); doc = await (await fetch(`${s.base}/api/v1/openapi.json`)).json(); });

describe("the description", () => {
  it("is OpenAPI 3.1, names every address once, and every reference in it leads somewhere", () => {
    expect(doc.openapi).toBe("3.1.0");
    const all = Object.entries(doc.paths as Record<string, Record<string, { operationId: string; responses: Record<string, unknown>; security: unknown[] }>>).flatMap(([p, m]) => Object.entries(m).map(([k, v]) => ({ p, k, v })));
    expect(all.length).toBeGreaterThan(40);
    expect(new Set(all.map((x) => x.v.operationId)).size).toBe(all.length);
    for (const x of all) { expect(x.v.responses["200"], x.p).toBeTruthy(); expect(x.v.responses["500"], x.p).toBeTruthy(); }
    for (const [, name] of JSON.stringify(doc).matchAll(/"#\/components\/schemas\/([^"]+)"/g)) expect(doc.components.schemas[name!], name).toBeTruthy();
    for (const p of ["Garment", "Outfit", "Preferences", "Weather", "Worn", "Problem"]) expect(doc.components.schemas[p]).toBeTruthy();
  });
  it("says who may come in, and the server does what it says", async () => {
    for (const [p, methods] of Object.entries(doc.paths as Record<string, Record<string, { security: unknown[] }>>)) for (const [m, op] of Object.entries(methods)) {
      if (!op.security.length) continue;
      const r = await s.browser().call(m.toUpperCase(), p.replace(/\{\w+\}/g, "0123456789ab"), m === "get" || m === "delete" ? undefined : {});
      expect(r.status, `${m} ${p}`).toBe(401);
    }
  });
  it("lists the statuses that are really given", async () => {
    const listed = (p: string, m: string) => Object.keys(doc.paths[p][m].responses).map(Number);
    for (const [m, real, path, body] of [["post", "/garments", "/garments", {}], ["patch", "/garments/0123456789ab", "/garments/{id}", { warmth: 2 }], ["post", "/cutouts", "/cutouts", new TextEncoder().encode("x")], ["put", "/history/2027-01-01", "/history/{date}", {}], ["post", "/invite/x", "/invite/{token}", { join: true }]] as const) {
      const r = await s.owner.call(m.toUpperCase(), real, body);
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(listed(path, m), `${m} ${path} ${r.status}`).toContain(r.status);
      expect(r.body).toMatchObject({ type: "about:blank", status: r.status, title: expect.any(String), detail: expect.any(String) });
    }
  });
});

describe("cleaning a photo", () => {
  it("gives the garment back on a clear ground, says where it was, and keeps nothing", async () => {
    const before = await s.owner.ok("GET", "/closet"), r = await s.owner.fetch("POST", "/api/v1/cutouts", await photo()), out = await sharp(Buffer.from(await r.arrayBuffer())).metadata(), box = r.headers.get("cutout-box")!.split(",").map(Number);
    expect([r.status, r.headers.get("content-type"), out.format, out.hasAlpha, r.headers.get("cutout-service"), r.headers.get("cache-control")]).toEqual([200, "image/webp", "webp", true, "stand-in", "no-store"]);
    expect(box[0]).toBeCloseTo(0.2, 1); expect(box[3]).toBeCloseTo(0.7, 1);
    expect(await s.owner.ok("GET", "/closet")).toEqual(before);
  });
  it("opens for a person who may edit and for an agent that may, and for nobody else", async () => {
    const p = await photo(), call = async (key: string) => fetch(`${s.base}/api/v1/cutouts`, { method: "POST", headers: { "content-type": "image/jpeg", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: p as BodyInit });
    expect((await call((await s.key({ edit: true })).key)).status).toBe(200);
    expect((await call((await s.key({ photos: true })).key)).status).toBe(403);
    expect((await call("dar_guess")).status).toBe(401);
    expect((await call("")).status).toBe(403); // not from the site
    expect((await s.browser().fetch("POST", "/api/v1/cutouts", p)).status).toBe(401);
    // the key opens this address only
    expect((await fetch(`${s.base}/api/v1/garments`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${(await s.key({ edit: true })).key}` }, body: JSON.stringify(SHIRT) })).status).toBe(403);
  });
  it("is limited in how many photos one person sends in a short time", async () => {
    const x = await closet(), p = new TextEncoder().encode("x"), codes = [];
    for (let i = 0; i < 42; i++) codes.push((await x.owner.fetch("POST", "/api/v1/cutouts", p)).status);
    expect(codes.slice(0, 40).every((c) => c === 415)).toBe(true);
    expect(codes.slice(40)).toEqual([429, 429]);
  });
});

const MODEL = join(programs, "..", "model", "isnet-general-use.onnx"), worker = join(programs, "cut-worker.js");
describe.skipIf(!existsSync(MODEL))("our own cleaning, with the real model", () => {
  it("cuts a garment out, in a program of its own", async () => {
    const p = await readPhoto(Buffer.from(await photo({ seed: 3 }))), r = await cutouts(isnet({ worker, model: MODEL })).cut(p);
    expect(r.cleaner).toBe("isnet");
    expect(r.box[2]).toBeGreaterThan(0.4);
    expect(r.box[2]).toBeLessThan(0.8);
  });
  it("is stopped when it takes too long or too much memory, and the next photo still works", async () => {
    const p = await readPhoto(Buffer.from(await photo({ seed: 4 })));
    await expect(cutouts(isnet({ worker, model: MODEL }), { ms: 300 }).cut(p)).rejects.toMatchObject({ status: 504 });
    await expect(cutouts(isnet({ worker, model: MODEL, memoryMb: 200 })).cut(p)).rejects.toMatchObject({ status: 503 });
    await expect(cutouts(isnet({ worker, model: "/nowhere.onnx" })).cut(p)).rejects.toMatchObject({ status: 503 });
  });
});
