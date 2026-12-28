import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { closet, photo, SHIRT, TODAY } from "./helpers.ts";

type C = Awaited<ReturnType<typeof closet>>;
let s: C;
beforeAll(async () => { s = await closet(); });
const files = () => { const d = join(s.dataDir, "spaces", s.space, "photos"); return existsSync(d) ? readdirSync(d) : []; };

describe("a garment", () => {
  it("waits for a photo and a yes, and then is in the closet with a name made from its details", async () => {
    const g = await s.owner.ok("POST", "/garments", { type: "top", subtype: "shirt", colors: ["white", "blue"], warmth: 2, dressiness: 3 });
    expect(g).toMatchObject({ state: "waiting", name: "מכופתרת, לבן וכחול", pattern: "plain", photo: null });
    expect((await s.owner.call("PATCH", `/garments/${g.id}`, { state: "in" })).status).toBe(409);
    const r = await s.owner.ok("PUT", `/garments/${g.id}/photo`, await photo());
    expect(r).toMatchObject({ problem: null, garment: { state: "waiting", photo: { kind: "clean" } } });
    expect(r.box[0]).toBeCloseTo(0.2, 1);
    expect((await s.owner.ok("PATCH", `/garments/${g.id}`, { state: "in" })).state).toBe("in");
  });
  it("says which field is wrong, field by field", async () => {
    const r = await s.owner.call("POST", "/garments", { type: "sock", colors: [], warmth: 9, dressiness: 3, owner: "x" });
    expect(r.status).toBe(422);
    expect(r.headers.get("content-type")).toContain("application/problem+json");
    expect(r.body.errors.map((e: { pointer: string }) => e.pointer).sort()).toEqual(["/", "/colors", "/type", "/warmth"]);
    expect((await s.owner.call("POST", "/garments", { ...SHIRT, subtype: "boots" })).status).toBe(422);
  });
  it("changes one detail and leaves the others; a new type takes it out of the choice and moves the days it was worn", async () => {
    const top = await s.add(), bottom = await s.add({ type: "bottom", subtype: "jeans", colors: ["denim"] }), shoes = await s.add({ type: "shoes", subtype: "sneakers" });
    const set = { top: top.id, bottom: bottom.id, shoes: shoes.id };
    await s.owner.ok("PUT", "/choice", set);
    await s.owner.ok("PUT", `/history/${TODAY}`, set);
    expect(await s.owner.ok("PATCH", `/garments/${top.id}`, { note: "קצת קצר" })).toMatchObject({ note: "קצת קצר", colors: ["white"], subtype: "shirt" });
    expect(await s.owner.ok("PATCH", `/garments/${top.id}`, { type: "outer" })).toMatchObject({ type: "outer", subtype: "", lastWorn: TODAY });
    expect(await s.owner.ok("GET", "/choice")).toEqual({ bottom: bottom.id, shoes: shoes.id });
    expect((await s.owner.ok("GET", "/history"))[0].outfit).toEqual({ outer: top.id, bottom: bottom.id, shoes: shoes.id });
  });
  it("is deleted for good with its photos, and leaves the choice and the days", async () => {
    const g = await s.add({ type: "hat", subtype: "cap" }), mine = files().filter((f) => f.startsWith(g.id));
    expect(mine).toHaveLength(2);
    await s.owner.ok("PUT", "/choice", { hat: g.id });
    await s.owner.ok("DELETE", `/garments/${g.id}`);
    expect(files().filter((f) => f.startsWith(g.id))).toEqual([]);
    expect(await s.owner.ok("GET", "/choice")).toEqual({});
    expect((await s.owner.call("GET", `/garments/${g.id}`)).status).toBe(404);
    expect((await s.owner.fetch("GET", g.photo.url)).status).toBe(404);
  });
});

describe("a photo", () => {
  it("is kept without the place, the phone or anything else hidden in it", async () => {
    const sent = await photo({ gps: true });
    expect((await sharp(sent).metadata()).exif?.toString("latin1")).toContain("SecretPhone");
    const g = await s.add({}, sent);
    for (const p of [g.original, g.clean]) {
      const m = await sharp(Buffer.from(await (await s.owner.fetch("GET", p.url)).arrayBuffer())).metadata();
      expect([m.format, m.exif, m.xmp, m.iptc, m.width, m.height]).toEqual(["webp", undefined, undefined, undefined, p.width, p.height]);
    }
  });
  it("is refused when it is not a photo, too small, too many dots, too heavy or another kind of file", async () => {
    const g = await s.owner.ok("POST", "/garments", SHIRT), put = (b: Uint8Array, type = "image/jpeg") => s.owner.call("PUT", `/garments/${g.id}/photo`, b, { "content-type": type });
    const big = new Uint8Array(await sharp({ create: { width: 9000, height: 6000, channels: 3, background: "#fff" } }).png().toBuffer());
    expect((await put(new TextEncoder().encode("<svg onload=alert(1)>"))).status).toBe(415);
    expect((await put(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"/>'))).status).toBe(415);
    expect((await put(await photo({ width: 100, height: 100 }))).status).toBe(422);
    expect((await put(big, "image/png")).status).toBe(413);
    expect((await put(new Uint8Array(16 * 1024 * 1024))).status).toBe(413);
    expect((await put(await photo(), "text/html")).status).toBe(415);
    expect((await put((await photo()).slice(0, 4000))).status).toBe(422);
    expect((await put(new Uint8Array(0))).status).toBe(400);
    expect((await s.owner.ok("GET", `/garments/${g.id}`)).photo).toBeNull();
  });
  it("can be shown with its background, straightened, and cleaned again from the original", async () => {
    const g = await s.add(), before = g.clean.url;
    expect((await s.owner.ok("PATCH", `/garments/${g.id}/photo`, { show: "original" })).photo.kind).toBe("original");
    const r = await s.owner.ok("POST", `/garments/${g.id}/photo/fix`, { turn: 5, crop: [0.1, 0.1, 0.8, 0.4] });
    expect(r.garment.clean.url).not.toBe(before);
    expect(r.box[1] + r.box[3]).toBeLessThanOrEqual(0.51);
    expect(r.garment.original.url).toBe(g.original.url);
    expect((await s.owner.fetch("GET", before)).status).toBe(404);
    expect(files().filter((f) => f.startsWith(g.id))).toHaveLength(2);
  });
  it("opens only for the people of its closet", async () => {
    const g = await s.add(), other = await s.neighbour("next-door"), theirs = (await other.ok("GET", "/me")).closets[0].id;
    expect((await s.owner.fetch("GET", g.photo.url)).headers.get("cache-control")).toContain("private");
    expect((await s.browser().fetch("GET", g.photo.url)).status).toBe(401);
    expect((await other.fetch("GET", g.photo.url)).status).toBe(403);
    expect((await other.fetch("GET", g.photo.url.replace(s.space, theirs))).status).toBe(404);
    expect((await s.owner.fetch("GET", `/api/v1/photos/${s.space}/..%2Fcloset.db`)).status).toBe(404);
  });
});

describe("the same garment twice", () => {
  it("is asked about, never decided: the same photo with the same type and colour", async () => {
    const p = await photo({ seed: 501 }), first = await s.add({ type: "bag", subtype: "", colors: ["red"] }, p);
    const again = await s.owner.ok("POST", "/garments", { ...SHIRT, type: "bag", subtype: "", colors: ["red", "black"] });
    expect((await s.owner.ok("PUT", `/garments/${again.id}/photo`, p)).alike).toEqual([{ id: first.id, name: first.name }]);
    expect((await s.owner.ok("GET", "/closet")).garments.filter((g: { type: string }) => g.type === "bag")).toHaveLength(2);
    const kept = await s.owner.ok("POST", `/garments/${again.id}/merge`, { into: first.id });
    expect(kept).toMatchObject({ id: first.id, name: first.name, state: "in" });
    expect(kept.photo.url).not.toBe(first.photo.url);
    expect((await s.owner.call("GET", `/garments/${again.id}`)).status).toBe(404);
    expect((await s.owner.call("POST", `/garments/${first.id}/merge`, { into: first.id })).status).toBe(409);
  });
  it("is not asked about when the type or the colour is another", async () => {
    const p = await photo({ seed: 502 });
    await s.add({ type: "bag", subtype: "", colors: ["green"] }, p);
    const g = await s.owner.ok("POST", "/garments", { ...SHIRT, type: "bag", subtype: "", colors: ["yellow"] });
    expect((await s.owner.ok("PUT", `/garments/${g.id}/photo`, p)).alike).toEqual([]);
  });
});

describe("the choice and the days", () => {
  let top: { id: string }, bottom: { id: string }, shoes: { id: string }, dress: { id: string };
  beforeAll(async () => { top = await s.add(); bottom = await s.add({ type: "bottom", subtype: "jeans" }); shoes = await s.add({ type: "shoes", subtype: "boots" }); dress = await s.add({ type: "dress", subtype: "midi" }); });
  it("takes each garment only in the place of its type, and a dress without a top", async () => {
    expect((await s.owner.call("PUT", "/choice", { top: shoes.id })).status).toBe(422);
    expect((await s.owner.call("PUT", "/choice", { top: top.id, dress: dress.id })).status).toBe(422);
    expect((await s.owner.call("PUT", "/choice", { top: "0123456789ab" })).status).toBe(404);
    expect((await s.owner.call("PUT", "/choice", { socks: top.id })).status).toBe(422);
    const waiting = await s.owner.ok("POST", "/garments", SHIRT);
    expect((await s.owner.call("PUT", "/choice", { top: waiting.id })).status).toBe(409);
  });
  it("keeps one row for a day: writing it again replaces it, and taking it off brings the garments back", async () => {
    await s.owner.ok("PUT", `/history/${TODAY}`, { top: top.id, bottom: bottom.id, shoes: shoes.id });
    await s.owner.ok("PUT", `/history/${TODAY}`, { dress: dress.id, shoes: shoes.id });
    expect((await s.owner.ok("GET", "/history")).filter((h: { date: string }) => h.date === TODAY)).toEqual([{ date: TODAY, outfit: { dress: dress.id, shoes: shoes.id } }]);
    expect(await s.owner.ok("GET", `/garments/${dress.id}`)).toMatchObject({ lastWorn: TODAY, daysSinceWorn: 0 });
    expect((await s.owner.ok("GET", `/garments/${top.id}`)).lastWorn).toBeNull();
    await s.owner.ok("DELETE", `/history/${TODAY}`);
    expect((await s.owner.ok("GET", `/garments/${dress.id}`)).lastWorn).toBeNull();
  });
  it("does not write a day that has not come, a day that is not one, or half a set", async () => {
    const set = { dress: dress.id, shoes: shoes.id };
    for (const d of ["2027-03-11", "2027-02-30", "today", "9999-12-31"]) expect((await s.owner.call("PUT", `/history/${d}`, set)).status, d).toBe(422);
    expect((await s.owner.call("PUT", "/history/2027-03-01", { dress: dress.id })).status).toBe(422);
    expect((await s.owner.call("PUT", "/history/2027-03-01", set)).status).toBe(200);
  });
});

describe("preferences", () => {
  it("start with a city, no instructions, and a week for tops and dresses only; each is changed by itself", async () => {
    const x = await closet();
    expect(await x.owner.ok("GET", "/preferences")).toEqual({ city: "תל אביב", instructions: [], gaps: { top: 7, bottom: 0, dress: 7, outer: 0, shoes: 0, hat: 0, bag: 0 } });
    await x.owner.ok("PATCH", "/preferences", { gaps: { shoes: 3 } });
    expect(await x.owner.ok("PATCH", "/preferences", { instructions: ["בלי ג'ינס לעבודה\nוגם לא בשישי"] })).toMatchObject({ instructions: ["בלי ג'ינס לעבודה וגם לא בשישי"], gaps: { top: 7, shoes: 3 } });
    expect((await x.owner.call("PATCH", "/preferences", { gaps: { shoes: 31 } })).status).toBe(422);
    expect((await x.owner.call("PATCH", "/preferences", { email: "x" })).status).toBe(422);
  });
});

it("keeps five simple tables, and none for the weather, scores or what was offered", () => {
  const db = new DatabaseSync(join(s.dataDir, "spaces", s.space, "closet.db"), { readOnly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => (r as { name: string }).name);
  const columns = (t: string) => db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map((r) => (r as { name: string }).name);
  expect(tables).toEqual(["choices", "garments", "history", "photos", "preferences"]);
  expect(columns("choices")).toEqual(["person", "top", "bottom", "dress", "outer", "shoes", "hat", "bag"]);
  expect(columns("history")).toEqual(["person", "date", "top", "bottom", "dress", "outer", "shoes", "hat", "bag"]);
  db.close();
  expect(readFileSync(join(s.dataDir, "auth-secret")).length).toBeGreaterThan(40);
});
