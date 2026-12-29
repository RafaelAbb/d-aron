// Exact colours, a set by chance, and the picture of a set.
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { autoName, families, family } from "../src/core/color.ts";
import { colorsFit, draw, stops, whySet, type Rules } from "../src/core/match.ts";
import { COLOR_KEYS, COLORS, START_GAPS, type Color, type Garment, type Outfit, type Weather } from "../src/core/words.ts";
import { dayInWords, detail } from "../src/server/closet/card.ts";
import { closet, forecast, photo, type Browser } from "./helpers.ts";
import { full, onScreen, Phone } from "./phone.ts";

const garment = (id: string, d: Partial<Garment> = {}): Garment => ({ id, name: id, type: "top", subtype: "", colors: ["white"], pattern: "plain", warmth: 2, dressiness: 2, styles: ["casual"], state: "in", rain: true, cut: "", note: "", ...d });
const free: Rules = { day: null, gaps: { ...START_GAPS, top: 0, dress: 0 }, worn: {} };
const phones: Phone[] = [];
const phone = async (b: Browser, path = "/") => { const p = new Phone(b); phones.push(p); return p.open(path); };
afterEach(() => { for (const p of phones.splice(0)) { expect(p.problems).toEqual([]); p.close(); } });

describe("an exact colour", () => {
  it("counts as the named colour that people would call it", () => {
    for (const k of COLOR_KEYS) expect(family(COLORS[k][1] as Color), k).toBe(k);
    const said: Record<string, string> = { "#3a7d44": "green", "#7fc97f": "green", "#6b7a2e": "green", "#0b3d91": "blue", "#101820": "black", "#9ad0ec": "lightblue", "#ff5a36": "orange", "#f4c2c2": "pink", "#722f37": "burgundy", "#c3b091": "beige", "#fafafa": "white", "#777777": "grey", "#51087e": "purple", "#ffe135": "yellow", "#e32636": "red", "#088f8f": "turquoise", "#4b3621": "brown" };
    for (const [hex, name] of Object.entries(said)) expect(family(hex as Color), hex).toBe(name);
    expect(autoName({ type: "top", subtype: "shirt", colors: ["#3a7d44", "green", "#fafafa"] })).toBe("מכופתרת, ירוק ולבן");
    expect(families(["#3a7d44", "green"])).toEqual(["green"]);
  });
  it("is matched like it, so a green trousers and a custom red do not go together", () => {
    const green = garment("a", { colors: ["#3a7d44"] }), red = garment("b", { type: "bottom", colors: ["#d01030"] }), teal = garment("c", { type: "bottom", colors: ["#0f8b8d"] }), sand = garment("d", { type: "bottom", colors: ["#c8b08a"] });
    expect([red, teal, sand].map((x) => colorsFit(green, x))).toEqual([false, true, true]);
  });
  it("is kept as it was chosen, found by its family, and refused when it is not a colour", async () => {
    const s = await closet(), g = await s.add({ colors: ["#3A7D44", "white"], name: "" }), a = await s.key({ edit: true });
    expect(g).toMatchObject({ colors: ["#3a7d44", "white"], name: "מכופתרת, ירוק ולבן" });
    expect((await a.use("list_garments", { color: "green" })).garments[0]).toMatchObject({ id: g.id, colors: ["#3a7d44", "white"], colorsCountAs: ["green", "white"] });
    expect((await a.use("list_garments", { color: "red" })).count).toBe(0);
    expect((await a.use("update_garment", { garment: g.id, colors: ["#112233"] })).colors).toEqual(["#112233"]);
    for (const bad of ["#12345", "#gggggg", "#1234567", "3a7d44", "#fff;url(x)", "constructor", "#3a7d44\n"]) expect((await s.owner.call("PATCH", `/garments/${g.id}`, { colors: [bad] })).status, bad).toBe(422);
  });
  it("is asked about like its family when a new garment looks the same", async () => {
    const s = await closet(), one = await photo({ seed: 5 }), a = await s.add({ colors: ["green"], name: "א" }, one);
    const g = await s.owner.ok("POST", "/garments", { type: "top", colors: ["#3a7d44"], warmth: 2, dressiness: 2 });
    expect((await s.owner.ok("PUT", `/garments/${g.id}/photo`, one)).alike.map((x: { id: string }) => x.id)).toEqual([a.id]);
  });
  it("comes from the phone's picker, in the form and in a garment's details, and filters by its family", async () => {
    const s = await closet(), p = await phone(s.owner, "/add");
    await p.tap('[data-a="gallery"]'); await p.give(await photo());
    await p.type('input[data-own="draft"]', "#112233"); await p.type('input[data-own="draft"]', "#112233", "change"); await p.type('input[data-own="draft"]', "#3a7d44", "change"); // as some phones tell of every step
    expect(p.$$('[data-f="colors"][aria-pressed="true"]')).toHaveLength(0);
    expect(p.$('[data-own-add]')!.textContent).toContain("קרוב לירוק");
    await p.tap("[data-own-add]");
    expect(p.$('[data-f="colors"][data-v="#3a7d44"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(p.$("#fb")!.textContent).toContain("נחשב לצבע הקרוב: ירוק");
    for (const [f, v] of [["type", "top"], ["warmth", "2"], ["dressiness", "3"]]) await p.tap(`[data-a="draft"][data-f="${f}"][data-v="${v}"]`);
    await p.tap('[data-a="save-new"]'); await p.settle(200);
    const g = (await s.owner.ok("GET", "/closet")).garments[0];
    expect(g.colors).toEqual(["#3a7d44"]);
    await s.owner.ok("PATCH", `/garments/${g.id}`, { state: "in" });
    const c = await phone(s.owner, "/closet");
    await c.tap("#fbtn");
    expect(c.$$('[data-a="f-color"]').map((x) => x.dataset.v)).toEqual(["green"]);
    await c.tap('[data-a="f-color"][data-v="green"]'); await c.tap("#x"); await c.tap("#mode"); await c.tap(".tile");
    await c.tap('[data-a="open-field"][data-f="colors"]'); await c.type('input[data-own="garment"]', "#ffe135", "change"); await c.tap("[data-own-add]"); await c.settle(80);
    expect((await s.owner.ok("GET", `/garments/${g.id}`)).colors).toEqual(["#3a7d44", "#ffe135"]);
    await c.tap('[data-a="set"][data-f="colors"][data-v="#3a7d44"]'); await c.settle(80);
    expect((await s.owner.ok("GET", `/garments/${g.id}`)).colors).toEqual(["#ffe135"]);
  });
});

describe("a set by chance", () => {
  const all = [garment("t1"), garment("t2", { colors: ["red"] }), garment("t3", { state: "wash" }), garment("b1", { type: "bottom" }), garment("b2", { type: "bottom", colors: ["green"] }), garment("s1", { type: "shoes" })];
  it("is always one that passes, can be any of them, and is another one than now", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) { const r = draw(all, free)!; expect(whySet(r.set, free)).toEqual([]); expect(r.of).toBe(3); seen.add(r.set.map((g) => g.id).join()); }
    expect(seen.size).toBe(3);
    const now: Outfit = { top: "t1", bottom: "b1", shoes: "s1" };
    for (let i = 0; i < 60; i++) expect(draw(all, free, now)!.set.map((g) => g.id)).not.toEqual(["t1", "b1", "s1"]);
    expect(draw(all, free, {}, () => 1)!.set).toHaveLength(3);
    expect(draw([all[0]!, all[3]!, all[5]!], free, now)!.set).toHaveLength(3); // the only one there is
  });
  it("is drawn from what suits the weather best, and from the rest when nothing does", () => {
    const wet = { ...free, day: { min: 12, max: 16, rain: 80 } }, dry = [all[0]!, all[3]!, garment("s1", { type: "shoes", rain: false })], boots = garment("s2", { type: "shoes", rain: true }), thin = garment("o1", { type: "outer", rain: false }), coat = garment("o2", { type: "outer", rain: true }), ids = (l: Garment[]) => new Set(Array.from({ length: 80 }, () => draw(l, wet)!.set.map((g) => g.id).join()));
    expect(ids(dry)).toEqual(new Set(["t1,b1,s1"])); // no jacket, and shoes that are not for the rain
    expect(ids([...dry, boots])).toEqual(new Set(["t1,b1,s2"]));
    expect(ids([...dry, boots, thin])).toEqual(new Set(["t1,b1,s2,o1"]));
    expect(ids([...dry, boots, thin, coat])).toEqual(new Set(["t1,b1,s2,o2"]));
    expect(draw([...dry, boots, thin, coat], wet)!.of).toBe(1);
    expect(ids([...dry, garment("o3", { type: "outer", state: "wash" })])).toEqual(new Set(["t1,b1,s1"]));
    expect(ids([garment("t4", { colors: ["red"] }), all[3]!, all[5]!, garment("o4", { type: "outer", colors: ["green"] })])).toEqual(new Set(["t4,b1,s1"])); // the only jacket does not go with it
  });
  it("is another set than now also when only one suits the day best, and says that it is not the best", () => {
    const wet = { ...free, day: { min: 12, max: 16, rain: 80 } }, l = [all[0]!, all[3]!, garment("s1", { type: "shoes", rain: false }), garment("s2", { type: "shoes", rain: true })];
    expect(draw(l, wet)).toMatchObject({ of: 1, best: true, only: false });
    const next = draw(l, wet, { top: "t1", bottom: "b1", shoes: "s2" })!;
    expect(next.set.map((g) => g.id)).toEqual(["t1", "b1", "s1"]); expect(next).toMatchObject({ of: 1, best: false });
    expect(draw(l.slice(0, 3), wet, { top: "t1", bottom: "b1", shoes: "s1" })).toMatchObject({ of: 1, best: true, only: true });
  });
  it("says what stops it when nothing passes", () => {
    expect(stops([all[0]!], free)).toEqual(["missing"]);
    expect(draw([all[1]!, all[4]!, all[5]!], free)).toBeNull();
    expect(stops([all[1]!, all[4]!, all[5]!], free)).toEqual(["color"]);
    expect(stops([all[0]!, all[3]!, all[5]!], { ...free, gaps: START_GAPS, worn: { t1: 1 } })).toEqual(["recent"]);
  });
  it("is one press on the first screen: written, told as a draw, drawn again, and taken back", async () => {
    const s = await full(), p = await phone(s.owner), before = (await s.now()).choice;
    await p.tap('[data-a="draw"]'); await p.settle(80);
    const now = (await s.now()).choice;
    expect(now).not.toEqual(before); expect(onScreen(p)).toEqual(now);
    expect(p.$("#ft")!.textContent).toContain("בלי שיקול");
    expect(p.$("#dn")!.textContent).toMatch(/הוגרל.*מתוך 4 סטים.*אג'נט מחובר/s);
    await p.tap('#dn [data-a="draw"]'); await p.settle(80);
    await p.tap('[data-a="undraw"]'); await p.settle(80);
    expect((await s.now()).choice).toEqual(before); expect(onScreen(p)).toEqual(before); expect(p.$("#dn")!.textContent).toBe("");
    await p.tap('[data-a="draw"]'); await p.settle(80);
    const top = (await s.now()).choice.top === s.g.white.id ? s.g.black.id : s.g.white.id;
    await p.tap('[data-a="swap"][data-t="top"]'); await p.tap(`[data-a="pick"][data-id="${top}"]`); await p.settle(80);
    expect(p.$("#dn")!.textContent).toBe(""); // their own set now
  });
  it("moves, where movement is welcome, and is one draw also for a quick double press", async () => {
    const s = await full(), p = await phone(s.owner), before = (await s.now()).choice, asked = p.asked.length;
    p.dom.window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
    p.press('[data-a="draw"]'); p.press('[data-a="draw"]'); await p.settle(900);
    expect(p.asked.slice(asked).filter((x) => !x.startsWith("GET"))).toEqual(["PUT /api/v1/choice"]);
    expect((await s.now()).choice).not.toEqual(before); expect(onScreen(p)).toEqual((await s.now()).choice);
    p.press('[data-a="draw"]'); await p.tap('nav [data-v="closet"]'); await p.settle(700);
    expect(p.asked.slice(asked).filter((x) => !x.startsWith("GET"))).toHaveLength(1); // they went to another screen, so nothing was written
  });
  it("starts from what the server has now, so a set of an agent is not mixed into it, and can come back", async () => {
    const s = await full(), a = await s.key({ edit: true }), p = await phone(s.owner), bag = await s.add({ type: "bag", styles: [] });
    const its = { top: s.g.black.id, bottom: s.g.beige.id, shoes: s.g.shoes.id, bag: bag.id };
    await a.use("set_choice", { outfit: its });
    await p.tap('[data-a="draw"]'); await p.settle(80);
    const now = (await s.now()).choice;
    expect(now.bag).toBeUndefined(); expect([now.top, now.bottom]).not.toEqual([its.top, its.bottom]); expect(onScreen(p)).toEqual(now);
    expect(p.$("#dn")!.textContent).toContain("כובע ותיק לא נכנסים");
    await p.tap('[data-a="undraw"]'); await p.settle(80);
    expect((await s.now()).choice).toEqual(its); expect(p.doc.activeElement!.id).toBe("dr");
    // A double press on it is one, and when it could not be written the way back stays.
    await p.tap('[data-a="draw"]'); await p.settle(80); const d = onScreen(p);
    p.onTheWay = async (m, u) => { if (m === "PUT" && u.includes("/choice")) return 503; };
    await p.tap('[data-a="undraw"]'); await p.settle(80); expect(onScreen(p)).toEqual(d);
    p.onTheWay = async () => {};
    p.press('[data-a="undraw"]'); p.press('[data-a="undraw"]'); await p.settle(80);
    expect((await s.now()).choice).toEqual(its); expect(p.$("#toast")!.textContent).not.toMatch(/[a-z]{4}/);
    // And a set that was chosen after the draw is not taken back with it.
    await p.tap('[data-a="draw"]'); await p.settle(80); await a.use("set_choice", { outfit: its });
    await p.tap('[data-a="undraw"]'); await p.settle(80);
    expect((await s.now()).choice).toEqual(its); expect(onScreen(p)).toEqual(its);
  });
  it("tells clothes that are in the wash from clothes that are not there", async () => {
    const s = await full(), p = await phone(s.owner);
    await s.owner.ok("PATCH", `/garments/${s.g.shoes.id}`, { state: "wash" });
    await p.tap('[data-a="draw"]'); await p.settle(80);
    expect(p.$("#in")!.textContent).toContain("בכביסה"); expect(p.$('#in .go')!.dataset.v).toBe("closet");
  });
  it("says what is missing in a small closet, and is not offered to someone who only looks", async () => {
    const s = await closet(); await s.add();
    const p = await phone(s.owner); await p.tap('[data-a="draw"]');
    expect(p.$("#in")!.textContent).toContain("נעליים");
    expect((await phone(await s.guest())).$('[data-a="draw"]')).toBeNull();
  });
  it("reaches an agent that asks for a draw, and writes nothing", async () => {
    const s = await full(), a = await s.key(), before = (await s.now()).choice, r = await a.use("draw_set");
    expect(r).toMatchObject({ outOf: 4, atLeast: false }); expect(r.drawn.garments).toHaveLength(3); expect(r.drawn.outfit).not.toEqual(before);
    expect((await s.now()).choice).toEqual(before);
    const small = await closet(); await small.add();
    expect(await (await small.key()).use("draw_set")).toMatchObject({ drawn: null, stoppedBy: ["missing"] });
  });
});

describe("the picture of a set", () => {
  const rainy: Weather = { ...forecast(8, 15, 70), hours: [{ hour: 6, temp: 8, rain: 70 }, { hour: 13, temp: 15, rain: 30 }, { hour: 21, temp: 10, rain: 0 }] };
  it("says the day in fixed words, by the limits of the matching", () => {
    expect(dayInWords(rainy)).toBe("קריר וגשום, 70%. כדאי שכבה עליונה");
    expect(dayInWords(forecast(17, 22))).toBe("נעים");
    expect(dayInWords(forecast(26, 33))).toBe("חם מאוד. עדיף בלי בגדים חמים");
    expect(dayInWords(forecast(25, 30, 30))).toBe("חם, אולי גשם, 30%. עדיף בלי בגדים חמים");
    expect(dayInWords(forecast(18, 35, 60))).toBe("חם מאוד וגשום, 60%. עדיף בלי בגדים חמים, כדאי שכבה שאפשר להוריד");
    expect(dayInWords(forecast(12, 21))).toBe("נעים. כדאי שכבה שאפשר להוריד");
  });
  it("does not say again what the name says", () => {
    expect(detail(garment("x", { name: "חולצה מכופתרת לבן", subtype: "shirt", styles: ["work"] }))).toBe("עבודה");
    expect(detail(garment("x", { name: "אהובה", subtype: "shirt", colors: ["#3a7d44"], pattern: "stripes" }))).toBe("מכופתרת · ירוק · פסים · יומיומי");
  });
  it("comes to the person and to an agent with the pictures permission, and to nobody else", async () => {
    const s = await full({ weather: rainy }), a = await s.key({ photos: true, edit: true }), blind = await s.key({ edit: true }), get = (key: string) => fetch(`${s.base}/api/v1/choice/picture`, { headers: { authorization: `Bearer ${key}` } });
    const r = await a.raw("get_choice_picture"), said = JSON.parse(r.content[0].text), m = await sharp(Buffer.from(r.content[1].data, "base64")).metadata();
    expect(said.inThePicture.map((x: { id: string }) => x.id)).toEqual([s.g.white.id, s.g.jeans.id, s.g.shoes.id]);
    expect(JSON.stringify(said)).not.toContain("http"); // a key goes only where the agent already sends it
    expect(said.weather).toBe("8 to 15 degrees. קריר וגשום, 70%. כדאי שכבה עליונה");
    expect(m).toMatchObject({ format: "jpeg", width: 1080 }); expect(m.exif).toBeUndefined();
    const mine = await s.owner.fetch("GET", "/api/v1/choice/picture"), its = await get(a.key);
    for (const x of [mine, its]) { expect(x.status).toBe(200); expect(x.headers.get("content-type")).toBe("image/jpeg"); expect(x.headers.get("cache-control")).toBe("no-store"); expect((await x.arrayBuffer()).byteLength).toBeGreaterThan(20_000); }
    expect((await get(blind.key)).status).toBe(403); expect(await blind.tools()).not.toContain("get_choice_picture");
    expect((await get("dar_nothing")).status).toBe(401); expect((await fetch(`${s.base}/api/v1/choice/picture`)).status).toBe(401);
    expect((await s.owner.fetch("GET", "/api/v1/choice/picture", undefined, { origin: "https://evil.example", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await a.use("set_choice", { outfit: { top: s.g.black.id } })).next).toContain("get_choice_picture");
    await s.owner.ok("DELETE", `/closet/agents/${a.id}`); expect((await get(a.key)).status).toBe(401);
  });
  it("shows a neighbour their own closet only, and a guest the owner's set without the weather", async () => {
    const s = await full({ weather: rainy }), n = await s.neighbour(), g = await s.guest();
    expect((await n.call("GET", "/choice/picture")).status).toBe(409); // nothing is chosen there
    n.closet = s.space; expect((await n.call("GET", "/choice/picture")).status).toBe(403);
    const seen = await g.fetch("GET", "/api/v1/choice/picture"), own = await s.owner.fetch("GET", "/api/v1/choice/picture");
    expect(seen.status).toBe(200); expect(Buffer.from(await seen.arrayBuffer()).equals(Buffer.from(await own.arrayBuffer()))).toBe(false);
  });
  it("is drawn for every kind of set and name, and with no forecast", async () => {
    const s = await closet({ weather: null }), long = "<b>&\"' שמלה 🧥 عربي ".repeat(3).slice(0, 60), ids: Record<string, string> = {};
    for (const [type, d] of Object.entries({ dress: { name: long, colors: ["#3a7d44", "white", "red", "gold"] }, shoes: { name: "|" }, outer: { name: "🧥" }, hat: { name: "a" }, bag: { name: "‏תיק‏" } })) ids[type] = (await s.add({ type, ...d }, type === "bag" ? await photo({ width: 1600, height: 220 }) : type === "hat" ? await photo({ width: 220, height: 1600 }) : null)).id;
    await s.owner.ok("PATCH", `/garments/${ids.dress}/photo`, { show: "original" });
    await s.owner.ok("PUT", "/choice", ids);
    const r = await s.owner.fetch("GET", "/api/v1/choice/picture"); expect(r.status).toBe(200);
    expect(await sharp(Buffer.from(await r.arrayBuffer())).metadata()).toMatchObject({ width: 1080, height: 392 + 875 + 28 + 36 + 3 * 88 + 48 });
    await s.owner.ok("PUT", "/choice", { hat: ids.hat }); expect((await s.owner.fetch("GET", "/api/v1/choice/picture")).status).toBe(200);
  });
  it("is asked for as often as other pictures, and no more", async () => {
    const s = await full(), a = await s.key({ photos: true });
    for (let i = 0; i < 6; i++) await a.raw("get_choice_picture");
    const all: { error?: string }[] = []; for (let i = 0; i < 56; i++) all.push(await a.use("get_set_photos", { sets: [[s.g.white.id]] }));
    expect(all.map((x) => !!x.error)).toEqual(all.map((_, i) => i >= 54));
    expect((await s.owner.call("GET", "/choice/picture")).status).toBe(429);
  });
  it("holds the clothes: without the photo of one, only its place changes", async () => {
    const s = await full(), px = async () => sharp(Buffer.from(await (await s.owner.fetch("GET", "/api/v1/choice/picture")).arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
    const a = await px(), again = await px(), other = await s.add({ colors: ["white"], name: "לבנה", styles: ["casual"] }, await photo({ color: "#aa0000" }));
    expect(a.data.equals(again.data)).toBe(true);
    await s.owner.ok("PATCH", "/choice", { top: other.id });
    const b = await px(); let top = Infinity, bottom = 0;
    for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i]! - b.data[i]!) > 24) { const y = Math.floor(i / 3 / a.info.width); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    expect(top).toBeGreaterThan(392); expect(bottom).toBeLessThan(392 + 420); expect(bottom - top).toBeGreaterThan(100);
  });
  it("does not leave for someone whose permission ended while they waited", async () => {
    const w = forecast(16, 21); let go = () => {}, waits = false; const slow = new Promise<void>((ok) => { go = ok; });
    const s = await full({ slow: async () => { waits = true; await slow; return w; } }), a = await s.key({ photos: true }), g = await s.guest(); waits = false;
    const its = fetch(`${s.base}/api/v1/choice/picture`, { headers: { authorization: `Bearer ${a.key}` } }), tool = a.use("get_choice_picture");
    while (!waits) await new Promise((ok) => setTimeout(ok, 5));
    await new Promise((ok) => setTimeout(ok, 30)); await s.owner.ok("PATCH", `/closet/agents/${a.id}`, { edit: true, photos: false }); go();
    expect((await its).status).toBe(403); expect((await tool).error).toContain("הרשאה"); expect((await g.fetch("GET", "/api/v1/choice/picture")).status).toBe(200);
  });
  it("gives the line of drawings to nobody alone, and draws nothing for whoever left", async () => {
    const { oneByOne } = await import("../src/server/closet/card.ts"), done: string[] = [], by = (person: string, still = () => {}) => ({ person, still }), draw = (n: string) => async () => { await new Promise((ok) => setTimeout(ok, 10)); done.push(n); return n; };
    const line = [1, 2, 3, 4].map((i) => oneByOne(by("a"), draw(`a${i}`)).catch((e: { status: number }) => e.status)), b = oneByOne(by("b", () => { throw new Error("left"); }), draw("b")).catch(() => "left"), c = oneByOne(by("c"), draw("c"));
    expect(await Promise.all([...line, b, c])).toEqual(["a1", "a2", "a3", 503, "left", "c"]); expect(done).toEqual(["a1", "a2", "a3", "c"]);
    expect(await oneByOne(by("a"), draw("a5"))).toBe("a5");
  });
  it("counts an agent's calls like its other ones, also those that are refused", async () => {
    const s = await full(), a = await s.key(), get = () => fetch(`${s.base}/api/v1/choice/picture`, { headers: { authorization: `Bearer ${a.key}` } }).then((r) => r.status), all: number[] = [];
    for (let i = 0; i < 25; i++) all.push(...await Promise.all(Array.from({ length: 10 }, get)));
    expect(all.filter((x) => x === 403)).toHaveLength(240); expect(all.filter((x) => x === 429)).toHaveLength(10);
  });
});
