// What an agent can do with its tools.
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { closet, forecast, photo, SHIRT, TODAY } from "./helpers.ts";

type C = Awaited<ReturnType<typeof closet>>;
let s: C, a: Awaited<ReturnType<C["key"]>>, ids: Record<string, string>;
const base64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
beforeAll(async () => {
  s = await closet();
  a = await s.key({ edit: true, photos: true });
  const add = async (d: object) => (await s.add({ styles: ["casual"], ...d })).id as string;
  ids = { white: await add({ name: "לבנה", note: "קצר" }), red: await add({ name: "אדומה", colors: ["red"] }), jeans: await add({ type: "bottom", subtype: "jeans", colors: ["denim"] }), green: await add({ type: "bottom", subtype: "wide", colors: ["green"] }), shoes: await add({ type: "shoes", subtype: "sneakers" }) };
});

describe("choosing", () => {
  it("reads the preferences, and is told plainly when there are no instructions", async () => {
    expect((await a.use("get_preferences")).noInstructions).toContain("no instructions yet");
    expect((await a.use("match_sets")).instructions).toContain("no instructions yet");
    await s.owner.ok("PATCH", "/preferences", { instructions: ["לא אדום בעבודה"] });
    expect(await a.use("get_preferences")).toMatchObject({ instructions: ["לא אדום בעבודה"] });
    expect((await a.use("get_preferences")).noInstructions).toBeUndefined();
    expect((await a.use("match_sets")).instructions).toEqual(["לא אדום בעבודה"]);
  });
  it("gets sets that pass, with fixed tags and facts, no score, and nothing that breaks a rule", async () => {
    const r = await a.use("match_sets"), tops = r.sets.map((x: { outfit: { top: string; bottom: string } }) => [x.outfit.top, x.outfit.bottom].join());
    expect(tops.sort()).toEqual([[ids.white, ids.jeans], [ids.white, ids.green], [ids.red, ids.jeans]].map((x) => x.join()).sort());
    expect(Object.keys(r.sets[0]).sort()).toEqual(["colors", "matches", "outfit", "suitsTheDay"]);
    expect(JSON.stringify(r)).not.toMatch(/score|rank|best/i);
    expect(r.few).toMatchObject({ ifLeftOut: { color: 4, style: 3 } });
  });
  it("can fix a garment, a colour or a style, and leave out only style or colour", async () => {
    expect((await a.use("match_sets", { keep: [ids.red] })).sets).toHaveLength(1);
    expect((await a.use("match_sets", { keep: [ids.red], leave_out: ["color"] })).sets).toHaveLength(2);
    expect((await a.use("match_sets", { color: "green" })).sets).toHaveLength(1);
    expect((await a.use("match_sets", { style: "evening" })).sets).toHaveLength(0);
    expect((await a.use("match_sets", { leave_out: ["wash"] })).error).toBeTruthy();
    expect((await a.use("match_sets", { keep: ["0123456789ab"] })).error).toContain("אין בגד כזה");
  });
  it("goes by the weather it is told only when it is told, and says when there is no forecast", async () => {
    const cold = await a.use("match_sets", { weather: "cold" }); // no layer in this closet: told, and nothing is kept out
    expect(cold.found).toBe((await a.use("match_sets")).found); expect(cold.sets.every((x: { suitsTheDay: boolean; noLayer?: string }) => !x.suitsTheDay && x.noLayer)).toBe(true);
    const x = await closet({ weather: null }), b = await x.key();
    expect((await b.use("match_sets")).weather).toContain("No forecast");
    for (const d of [{ type: "top" }, { type: "bottom" }, { type: "shoes" }]) await x.add(d);
    expect((await b.use("match_sets")).sets[0]).not.toHaveProperty("suitsTheDay");
  });
  it("gives the sets that suit the day first, over all the pages, and says what in the others does not", async () => {
    const x = await closet({ weather: forecast(12, 16, 80) }), b = await x.key({ edit: true }), id: Record<string, string> = {};
    for (const [k, d] of Object.entries({ t1: { type: "top" }, t2: { type: "top" }, b: { type: "bottom" }, dry: { type: "shoes" }, boots: { type: "shoes", rain: true }, thin: { type: "outer" }, coat: { type: "outer", rain: true } })) id[k] = (await x.add(d)).id;
    const pages = await Promise.all([0, 3, 6].map((skip) => b.use("match_sets", { count: 3, skip }))), all = pages.flatMap((r) => r.sets), wrong = (r: { notForToday?: unknown[] }) => r.notForToday?.length ?? 0;
    expect(all).toHaveLength(8); expect(new Set(all.map((r) => JSON.stringify(r.outfit))).size).toBe(8);
    expect(all.map(wrong)).toEqual([0, 0, 1, 1, 1, 1, 2, 2]);
    expect(all.map((r) => r.suitsTheDay)).toEqual([true, true, ...Array(6).fill(false)]);
    expect(await b.use("draw_set")).toMatchObject({ suitsTheDay: true, fromTheBest: true, outOf: 2, drawn: { outfit: { shoes: id.boots, outer: id.coat } } });
    const set = await b.use("set_choice", { outfit: { top: id.t1, bottom: id.b, shoes: id.dry } });
    expect(set.check).toMatchObject({ fits: true, fails: [], suitsTheDay: false, noLayer: expect.any(String), notForToday: [{ id: id.dry, why: ["not marked as good in rain"] }] });
  });
  it("writes the choice, which the site then shows, and hears which check it fails", async () => {
    const good = await a.use("set_choice", { outfit: { top: ids.white, bottom: ids.jeans, shoes: ids.shoes } });
    expect(good.check).toMatchObject({ fits: true, fails: [] });
    expect((await s.owner.ok("GET", "/closet")).choice).toEqual({ top: ids.white, bottom: ids.jeans, shoes: ids.shoes });
    const bad = await a.use("set_choice", { outfit: { top: ids.red, bottom: ids.green, shoes: ids.shoes } });
    expect(bad.check).toMatchObject({ fits: false, fails: ["color"] });
    expect((await a.use("set_choice", { outfit: { top: ids.shoes } })).error).toBeTruthy();
  });
  it("marks what was worn, and a worn top is then not offered for a week", async () => {
    await a.use("set_choice", { outfit: { top: ids.white, bottom: ids.jeans, shoes: ids.shoes } });
    expect(await a.use("mark_worn")).toMatchObject({ date: TODAY });
    expect((await a.use("get_history")).days[0]).toMatchObject({ date: TODAY, outfit: { top: { id: ids.white, name: "לבנה" } } });
    expect((await a.use("match_sets")).sets.every((x: { outfit: { top: string } }) => x.outfit.top !== ids.white)).toBe(true);
    expect((await a.use("mark_worn", { date: "2027-03-11" })).error).toBeTruthy();
    await s.owner.ok("DELETE", `/history/${TODAY}`);
  });
});

describe("pictures", () => {
  it("come only with their own permission, one for each set that was asked about", async () => {
    const r = await a.raw("get_set_photos", { sets: [[ids.white, ids.jeans, ids.shoes], [ids.red]] }), images = r.content.filter((c: { type: string }) => c.type === "image");
    expect(images).toHaveLength(2);
    expect((await sharp(Buffer.from(images[0].data, "base64")).metadata()).format).toBe("jpeg");
    expect((await a.use("get_set_photos", { sets: Array.from({ length: 7 }, () => [ids.white]) })).error).toBeTruthy();
    const edits = await s.key({ edit: true });
    expect(JSON.stringify([await edits.use("list_garments"), await edits.use("match_sets"), await edits.use("get_choice")])).not.toMatch(/webp|photos\//);
  });
});

describe("adding", () => {
  it("puts a garment with its photo straight into the closet, cleaned", async () => {
    const r = await a.use("add_garment", { type: "outer", subtype: "coat", colors: ["black"], warmth: 5, dressiness: 3, photo: base64(await photo()) });
    expect(r).toMatchObject({ added: true, garment: { state: "in", name: "מעיל, שחור", hasPhoto: true } });
    expect((await s.owner.ok("GET", `/garments/${r.garment.id}`)).photo.kind).toBe("clean");
  });
  it("asks when something like it is already there, and keeps nothing until there is an answer", async () => {
    const p = base64(await photo({ seed: 700 })), d = { type: "bag", colors: ["brown"], warmth: 3, dressiness: 3, photo: p }, first = await a.use("add_garment", d), count = async () => (await a.use("list_garments", { type: "bag" })).count;
    expect(await a.use("add_garment", d)).toMatchObject({ added: false, like: [{ id: first.garment.id }] });
    expect(await count()).toBe(1);
    expect(await a.use("add_garment", { ...d, not_the_same: true })).toMatchObject({ added: true });
    expect(await count()).toBe(2);
  });
  it("keeps the photo as it is when the cleaning fails, and nothing when the photo is not one", async () => {
    const x = await closet({ cleaner: { name: "broken", cut: async () => { const { Refused } = await import("../src/server/kit/accounts.ts"); throw new Refused("הניקוי נכשל", 503); } } }), b = await x.key({ edit: true });
    const r = await b.use("add_garment", { ...SHIRT, photo: base64(await photo()) });
    expect(r).toMatchObject({ added: true, garment: { state: "in" } });
    expect(r.background).toContain("הניקוי נכשל");
    expect((await b.use("add_garment", { ...SHIRT, photo: Buffer.from("hello").toString("base64") })).error).toBeTruthy();
    expect((await b.use("list_garments")).count).toBe(1);
  });
  it("can go without the photo: a link takes it once, and only for that garment", async () => {
    const r = await a.use("add_garment", { type: "hat", subtype: "cap", colors: ["navy"], warmth: 2, dressiness: 1 }), url = new URL(r.upload.orSendTheFile.url);
    expect(r.garment.state).toBe("waiting");
    expect((await a.use("update_garment", { garment: r.garment.id, state: "in" })).error).toBeTruthy();
    const put = async (path: string, b?: Uint8Array, type = "image/jpeg") => fetch(s.base + path, { method: "PUT", headers: { "content-type": type }, body: (b ?? await photo()) as BodyInit });
    expect(await (await fetch(s.base + url.pathname)).json()).toEqual({ name: "קסקט, כחול כהה" });
    expect((await put(url.pathname, new TextEncoder().encode("not a photo"))).status).toBe(415); // a photo that was refused may be sent again
    expect(await (await put(url.pathname)).json()).toMatchObject({ ok: true, waits: false });
    expect((await s.owner.ok("GET", `/garments/${r.garment.id}`)).state).toBe("in");
    expect((await put(url.pathname)).status).toBe(404);
    expect((await put("/api/v1/uploads/up_guess")).status).toBe(404);
    // Once it is in the closet, only its person replaces the photo.
    expect((await a.use("upload_link", { garment: r.garment.id })).error).toContain("באתר");
    const other = await a.use("add_garment", { type: "hat", colors: ["red"], warmth: 2, dressiness: 1 }), two = await a.use("upload_link", { garment: other.garment.id });
    expect((await put(new URL(other.upload.orSendTheFile.url).pathname)).status).toBe(404); // a new link ends the earlier one
    expect((await put(new URL(two.orSendTheFile.url).pathname)).status).toBe(200);
  });
  it("gives a link that ends with its agent's permission", async () => {
    const k = await s.key({ edit: true }), path = async () => new URL((await k.use("add_garment", { type: "bag", colors: ["purple"], warmth: 3, dressiness: 3 })).upload.orSendTheFile.url).pathname, one = await path(), two = await path();
    await s.owner.ok("PATCH", `/closet/agents/${k.id}`, { edit: false });
    expect((await fetch(s.base + one)).status).toBe(404);
    await s.owner.ok("PATCH", `/closet/agents/${k.id}`, { edit: true });
    expect((await fetch(s.base + one)).status).toBe(200);
    await s.owner.ok("DELETE", `/closet/agents/${k.id}`);
    expect((await fetch(s.base + two, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: await photo() as BodyInit })).status).toBe(404);
  });
  it("does not move a garment that was worn to another type, which could take it off the days", async () => {
    await s.owner.ok("PUT", `/history/${TODAY}`, { top: ids.white, bottom: ids.jeans, shoes: ids.shoes });
    expect((await a.use("update_garment", { garment: ids.white, type: "outer" })).error).toContain("באתר");
    await s.owner.ok("DELETE", `/history/${TODAY}`);
  });
  it("corrects details and the wash, and refuses fields and ids it does not know", async () => {
    expect(await a.use("update_garment", { garment: ids.white, state: "wash", warmth: 3 })).toMatchObject({ state: "wash", warmth: 3, name: "לבנה" });
    await a.use("update_garment", { garment: ids.white, state: "in" });
    for (const bad of [{ garment: ids.white, warmth: 6 }, { garment: ids.white, owner: "x" }, { garment: "../../x", warmth: 1 }, { garment: ids.white, name: "‮x" }]) expect((await a.use("update_garment", bad)).error, JSON.stringify(bad)).toBeTruthy();
  });
});

it("words are looked for one by one, keys that ended make room for new ones, and the description says who is refused", async () => {
  const s = await closet(), k = await s.key({ edit: true }); await s.add({ name: "מכופתרת, לבן" });
  expect((await k.use("list_garments", { text: "לבן מכופתרת" })).count).toBe(1);
  for (let i = 0; i < 19; i++) await s.key();
  expect((await s.owner.call("POST", "/closet/agents", { name: "עוד" })).status).toBe(409);
  s.accounts.db.prepare("UPDATE agent_keys SET expires_at = '2020-01-01T00:00:00.000Z' WHERE rowid % 2 = 0").run();
  expect((await s.owner.call("POST", "/closet/agents", { name: "עוד" })).status).toBe(200);
  const d = await (await fetch(`${s.base}/api/v1/openapi.json`)).json() as { paths: Record<string, Record<string, { responses: object }>> };
  for (const [p, m] of Object.entries(d.paths)) for (const [how, o] of Object.entries(m)) expect(Object.keys(o.responses), `${how} ${p}`).toContain("403");
});
