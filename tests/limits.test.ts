// What keeps one caller from stopping the server for everyone: size, number, time and turns.
import { request } from "node:http";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { findSets, varied, type Rules } from "../src/core/match.ts";
import { START_GAPS, type Garment, type Type } from "../src/core/words.ts";
import { cutouts, type Cleaner } from "../src/server/closet/cutouts.ts";
import express from "express";
import { Guesses } from "../src/server/kit/http.ts";
import { inTime, large } from "../src/server/route.ts";
import { closet, fakeCleaner, photo, programs, SHIRT } from "./helpers.ts";

/** Sends headers and the start of a body, and leaves the rest hanging. */
const half = (base: string, method: string, path: string, headers: Record<string, string>, start: Uint8Array | string) => { const r = request(base + path, { method, headers }); r.on("error", () => undefined); r.write(start); return r; };
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

describe("a large body", () => {
  it("is not read at all for someone who may not send one", async () => {
    const s = await closet(), much = new Uint8Array(12 * 1024 * 1024), before = process.memoryUsage().arrayBuffers;
    const open = Array.from({ length: 12 }, (_, i) => half(s.base, "PUT", `/api/v1/uploads/up_guess${i}`, { "content-type": "image/jpeg", "content-length": String(much.length) }, much.subarray(0, 64 * 1024)));
    const answers = await Promise.all(open.map((r) => new Promise<number>((ok) => r.on("response", (x) => ok(x.statusCode!)))));
    expect(new Set(answers)).toEqual(new Set([404, 429]));
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(5e6);
    for (const r of open) r.destroy();
  });
  it("is not unpacked: a small one that says it is much larger inside is refused", async () => {
    const s = await closet(), r = await s.owner.fetch("POST", "/api/v1/cutouts", new Uint8Array(gzipSync(Buffer.alloc(14 * 1024 * 1024))), { "content-encoding": "gzip" });
    expect(r.status).toBe(415);
    expect((await fetch(`${s.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", "content-encoding": "gzip", authorization: `Bearer ${(await s.key()).key}` }, body: gzipSync("{}") as BodyInit })).status).toBe(415);
  });
  it("comes in for two of one person and six in all, and the next is told to wait", async () => {
    const s = await closet(), others = [await s.neighbour("a"), await s.neighbour("b")], head = (b: typeof s.owner) => ({ origin: s.base, cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join("; "), "content-type": "image/jpeg", "content-length": "900000" }), hold = (b: typeof s.owner) => [1, 2].map(() => half(s.base, "POST", "/api/v1/cutouts", head(b), "x")), open = hold(others[0]!), last = await s.neighbour("c");
    await pause(150);
    const r = await others[0]!.fetch("POST", "/api/v1/cutouts", await photo());
    expect([r.status, r.headers.get("retry-after")]).toEqual([503, "5"]);
    expect((await s.owner.fetch("POST", "/api/v1/cutouts", await photo())).status).toBe(200); // one person does not stop another
    open.push(...hold(others[1]!), ...hold(last)); await pause(150);
    expect((await s.owner.fetch("POST", "/api/v1/cutouts", await photo())).status).toBe(503);
    for (const o of open) o.destroy();
    await pause(100);
    expect((await s.owner.fetch("POST", "/api/v1/cutouts", await photo())).status).toBe(200);
  });
});

it("a photo whose sender left while it was being checked who they are takes no place", async () => {
  let left: (() => void) | undefined; // set: the check goes on until the sender left
  const app = express().post("/", async (_q, r, next) => { if (left) await new Promise<void>((ok) => r.once("close", () => { ok(); left!(); })); next(); }, large(express.raw({ type: "image/jpeg" }), () => "one"), (_q, r) => void r.json({})), http = app.listen(0, "127.0.0.1");
  await pause(20);
  const base = `http://127.0.0.1:${(http.address() as { port: number }).port}`;
  for (let i = 0; i < 3; i++) { const gone = new Promise<void>((ok) => { left = ok; }), r = half(base, "POST", "/", { "content-type": "image/jpeg", "content-length": "60000" }, "x"); await pause(20); r.destroy(); await gone; await pause(5); }
  left = undefined;
  expect((await fetch(base, { method: "POST", headers: { "content-type": "image/jpeg" }, body: "x" })).status).toBe(200);
  http.close();
});
it("a body that does not arrive in time is let go, whoever sends it", async () => {
  const app = express().use(inTime(80)).use(express.json()).post("/", (_q, r) => void r.json({})), http = app.listen(0, "127.0.0.1");
  await pause(20);
  const base = `http://127.0.0.1:${(http.address() as { port: number }).port}`, r = request(base, { method: "POST", headers: { "content-type": "application/json", "content-length": "60000" } }), ended = new Promise((ok) => r.on("error", ok));
  r.write("{"); await ended;
  expect((await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(200);
  http.close();
});

describe("agents", () => {
  it("make one call in each request, and only one that may add clothes sends a long one", async () => {
    const s = await closet(), k = await s.key(), post = (body: string) => fetch(`${s.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${k.key}` }, body });
    expect((await post(JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }]))).status).toBe(400);
    expect((await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { x: "y".repeat(400_000) } }))).status).toBe(413);
  });
  it("share one pace between all the keys of a person, and a person has twenty keys at most", async () => {
    const s = await closet(), a = await s.key(), b = await s.key();
    for (let i = 0; i < 240; i++) await a.rpc("ping", {});
    expect((await b.rpc("ping", {})).status).toBe(429);
    for (let i = 0; i < 18; i++) await s.key();
    expect((await s.owner.call("POST", "/closet/agents", { name: "עוד" })).status).toBe(409);
  });
  it("have the same limit on photos as everyone", async () => {
    const s = await closet(), k = await s.key({ edit: true });
    for (let i = 0; i < 40; i++) await k.use("add_garment", { ...SHIRT, photo: "eA==" });
    expect((await k.use("add_garment", { ...SHIRT, photo: "eA==" })).error).toContain("הרבה תמונות");
    expect((await s.owner.fetch("POST", "/api/v1/cutouts", await photo())).status).toBe(429);
  });
});

it("pictures of sets are counted, and searching for cities too", async () => {
  const s = await closet(), k = await s.key({ photos: true }), g = await s.add();
  for (let i = 0; i < 60; i++) await k.raw("get_set_photos", { sets: [["000000000000"]] });
  expect((await k.use("get_set_photos", { sets: [[g.id]] })).error).toContain("Many pictures");
  for (let i = 0; i < 120; i++) await s.owner.call("GET", `/cities?name=${encodeURIComponent("חיפה")}`);
  expect((await s.owner.call("GET", `/cities?name=${encodeURIComponent("חיפה")}`)).status).toBe(429);
});

describe("cleaning", () => {
  const pic = { data: Buffer.from("x"), width: 1, height: 1 };
  it("takes one photo at a time, and nobody fills the line alone", async () => {
    let now = 0, most = 0;
    const real = { data: await sharp(await photo()).webp().toBuffer(), width: 600, height: 800 };
    const c = cutouts({ name: "slow", cut: async (p, signal) => { most = Math.max(most, ++now); await pause(20); now--; return fakeCleaner.cut(p, signal); } }, { waiting: 5, each: 3 });
    const r = await Promise.allSettled([...Array.from({ length: 5 }, () => c.cut(real, { who: "a" })), c.cut(real, { who: "b" })]);
    expect(r.map((x) => x.status === "fulfilled")).toEqual([true, true, true, false, false, true]);
    expect(most).toBe(1);
  });
  it("goes on to the next photo when a service never answers", async () => {
    let first = true;
    const deaf: Cleaner = { name: "deaf", cut: (p, s) => (first ? (first = false, new Promise(() => undefined)) : fakeCleaner.cut(p, s)) }, c = cutouts(deaf, { ms: 60 });
    await expect(c.cut(pic)).rejects.toMatchObject({ status: 504 });
    expect((await c.cut({ data: await sharp(await photo()).webp().toBuffer(), width: 600, height: 800 })).cleaner).toBe("deaf");
  });
  it("lets the running server open three kinds of photo and nothing else, and records nothing about its use", () => {
    const home = mkdtempSync(join(tmpdir(), "daron-home-")), svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"/>';
    const r = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", `
      import sharp from "sharp";
      const { onlyPhotos } = await import(${JSON.stringify(join(programs, "..", "src", "server", "closet", "photos.ts"))});
      onlyPhotos();
      const kinds = {}; for (const f of ["jpeg", "png", "webp"]) kinds[f] = await sharp(await sharp({ create: { width: 30, height: 30, channels: 3, background: "#123" } }).toFormat(f).toBuffer()).metadata().then((m) => m.format);
      kinds.svg = await sharp(Buffer.from(${JSON.stringify(svg)})).metadata().then(() => "open", () => "closed"); console.log(JSON.stringify(kinds));`], { encoding: "utf8", env: { ...process.env, HOME: home }, cwd: join(programs, "..") });
    expect(JSON.parse(r.stdout || r.stderr)).toEqual({ jpeg: "jpeg", png: "png", webp: "webp", svg: "closed" });
    expect(readFileSync(join(programs, "..", "src", "server", "closet", "cutouts.ts"), "utf8")).toContain('ORT_DISABLE_TELEMETRY: "1"');
    expect(existsSync(join(home, ".cache"))).toBe(false);
  });
});

describe("looking for sets", () => {
  const TYPES: Type[] = ["top", "bottom", "outer", "shoes", "hat", "bag"], rules: Rules = { day: { min: 16, max: 21, rain: 0 }, gaps: { ...START_GAPS }, worn: {} };
  const many = (n: number, d: Partial<Garment> = {}): Garment[] => Array.from({ length: n }, (_, i) => ({ id: String(i), name: "", type: TYPES[i % 6]!, subtype: "", colors: ["black"], pattern: "plain", warmth: 2, dressiness: 3, styles: ["casual"], state: "in", rain: true, cut: "", note: "", ...d }));
  it("answers in a moment, also when a large closet has nothing to give", () => {
    for (const [all, ask] of [[many(1500), { color: "gold" as const, add: ["outer" as const, "hat" as const, "bag" as const] }], [many(1500, { styles: [] }), { style: "work" as const, add: ["hat" as const] }], [[...many(600), ...many(1, { type: "hat", colors: ["gold"], styles: ["work"], id: "z" })], { color: "gold" as const, add: ["outer" as const, "hat" as const, "bag" as const] }]] as const) {
      const t = performance.now(), r = findSets(all as Garment[], ask as never, rules);
      expect(performance.now() - t).toBeLessThan(1500);
      expect(r.sets.length === 0 || r.capped).toBe(true);
    }
  });
  it("shows sets from everywhere among very many, page after page, without holding the server", () => {
    const { sets } = findSets(many(120), { add: ["outer", "hat", "bag"] }, rules), t = performance.now(), a = varied(sets, 20), b = varied(sets, 20, 200);
    expect(sets.length).toBeGreaterThan(2000);
    expect(performance.now() - t).toBeLessThan(200);
    expect(new Set([...a, ...b]).size).toBe(40);
    expect(varied(sets, 20, 20)[0]).toBe(varied(sets, 40)[20]);
    expect(new Set(varied(sets, 40).flatMap((x) => x.map((g) => g.id))).size).toBeGreaterThan(100); // of 120: no top is left out for its place in the closet
  });
  it("counts wrong tries without forgetting the others when many new names come", () => {
    const g = new Guesses(1);
    for (let i = 0; i < 6000; i++) g.fail(`old ${i}`);
    g.fail("kept"); for (let i = 0; i < 15_000; i++) g.fail(`new ${i}`);
    expect(g.blocked("kept")).toBe(true);
  });
});
