// Quick fingers, slow networks, two phones and a page that stayed open: the screen and the server end up the same.
import { afterEach, describe, expect, it } from "vitest";
import { closet, photo, type Browser } from "./helpers.ts";
import { full, onScreen, Phone, wait } from "./phone.ts";

const phones: Phone[] = [];
const phone = async (b: Browser, path = "/") => { const p = new Phone(b); phones.push(p); return p.open(path); };
afterEach(() => { for (const p of phones.splice(0)) { expect(p.problems).toEqual([]); p.close(); } });
const swap = async (p: Phone, t: string, id: string) => { await p.tap(`[data-a="swap"][data-t="${t}"]`); p.press(`[data-a="pick"][data-id="${id}"]`); };
describe("the choice", () => {
  it("goes back to what the server has when changes are refused, and is not written as worn", async () => {
    const s = await full(), p = await phone(s.owner);
    p.onTheWay = async (m, u) => { if (m === "PATCH" && u.includes("/choice")) { await wait(60); return 409; } };
    await p.tap('[data-a="swap"][data-t="top"]'); p.press(`[data-a="pick"][data-id="${s.g.black.id}"]`);
    p.press("#wear");
    await p.settle(150);
    expect(onScreen(p)).toEqual({ top: s.g.white.id, bottom: s.g.jeans.id, shoes: s.g.shoes.id });
    expect((await s.now()).history).toEqual([]);
    await p.tap('nav [data-v="closet"]'); await p.tap("#mode"); await p.tap(`.tile[data-id="${s.g.black.id}"]`); await p.tap("#into"); await p.settle(150);
    expect(onScreen(p).top).toBe(s.g.white.id);
  });
  it("changes one garment, and leaves what another phone or an agent changed beside it", async () => {
    const s = await full(), p = await phone(s.owner);
    await s.owner.ok("PUT", "/choice", { top: s.g.white.id, bottom: s.g.beige.id, shoes: s.g.shoes.id });
    await swap(p, "top", s.g.black.id); await p.settle();
    expect((await s.now()).choice).toEqual({ top: s.g.black.id, bottom: s.g.beige.id, shoes: s.g.shoes.id });
    expect(onScreen(p).bottom).toBe(s.g.beige.id);
  });
});

describe("wearing", () => {
  it("keeps what was on the screen, and then shows what someone else chose meanwhile", async () => {
    const s = await full(), p = await phone(s.owner), unseen = { top: s.g.black.id, bottom: s.g.beige.id, shoes: s.g.shoes.id }, seen = onScreen(p);
    await s.owner.ok("PUT", "/choice", unseen);
    await p.tap("#wear");
    expect((await s.now()).history[0].outfit).toEqual(seen);
    expect(onScreen(p)).toEqual(unseen);
    expect(p.$("#wear")!.textContent).toBe("לבשתי את זה");
  });
  it("writes nothing when one of two quick changes was refused", async () => {
    const s = await full(), p = await phone(s.owner); let n = 0;
    p.onTheWay = async (m, u) => { if (m === "PATCH" && u.includes("/choice")) { await wait(40); if (++n === 1) return 503; } };
    for (const [t, id] of [["top", s.g.black.id], ["bottom", s.g.beige.id]]) { p.press(`[data-a="swap"][data-t="${t}"]`); p.press(`[data-a="pick"][data-id="${id}"]`); }
    p.press("#wear"); await p.settle(150);
    expect((await s.now()).history).toEqual([]);
    expect(onScreen(p)).toEqual((await s.now()).choice);
  });
  it("is kept also when the reading after it fails", async () => {
    const s = await full(), p = await phone(s.owner); let wrote = false;
    p.onTheWay = async (m) => { if (m === "PUT") wrote = true; else if (wrote) return 503; };
    await p.tap("#wear");
    expect([(await s.now()).history.length, p.$("#wear")!.textContent, p.$("#toast")!.textContent]).toEqual([1, "נשמר בהיסטוריה", "הסט נשמר בהיסטוריה"]);
  });
});

describe("a page that stayed open", () => {
  it("writes today, and not over yesterday", async () => {
    let today = "2027-03-10";
    const s = await full({ today: () => today }), p = await phone(s.owner);
    await p.tap("#wear");
    today = "2027-03-11";
    await swap(p, "bottom", s.g.beige.id); await p.settle();
    const w = p.dom.window as unknown as { Date: DateConstructor }, now = w.Date.now.bind(w.Date); w.Date.now = () => now() + 3 * 3_600_000;
    await p.tap("#wear");
    const h = (await s.now()).history;
    expect(h.map((x: { date: string; outfit: { bottom: string } }) => [x.date, x.outfit.bottom])).toEqual([["2027-03-11", s.g.beige.id], ["2027-03-10", s.g.jeans.id]]);
  });
  it("shows what changed meanwhile when it is looked at again", async () => {
    const s = await full(), p = await phone(s.owner);
    await s.owner.ok("PUT", "/choice", { top: s.g.black.id, bottom: s.g.beige.id, shoes: s.g.shoes.id });
    await p.comeBack(30);
    expect(onScreen(p)).toEqual({ top: s.g.black.id, bottom: s.g.beige.id, shoes: s.g.shoes.id });
  });
  it("counts days since a garment was worn as the server does, also for days it was not shown", async () => {
    const s = await full(), old = await s.add({ type: "bag", name: "תיק", colors: ["black"], styles: ["casual"] });
    await s.owner.ok("PUT", "/history/2027-01-01", { top: s.g.white.id, bottom: s.g.jeans.id, shoes: s.g.shoes.id, bag: old.id });
    for (let d = 1; d <= 35; d++) await s.owner.ok("PUT", `/history/${new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10)}`, { top: s.g.black.id, bottom: s.g.jeans.id, shoes: s.g.shoes.id });
    const p = await phone(s.owner), text = () => p.$(`.tile[data-id="${old.id}"] small`)!.textContent;
    await p.tap("#wear"); await p.tap('nav [data-v="closet"]'); await p.tap("#mode");
    expect(text()).toBe("נלבש לפני 68 יום");
  });
  it("goes to the sign-in page when the session ended", async () => {
    const s = await full(), p = await phone(s.owner, "/closet");
    await s.owner.ok("POST", "/sign-out");
    await p.tap("#mode"); await p.tap(`.tile[data-id="${s.g.white.id}"]`); await p.tap('[data-a="state"][data-v="wash"]');
    expect(p.asked.at(-1)).toContain("PATCH"); // jsdom does not leave the page; the address it would go to is tested by hand
    expect(p.$("#toast")!.textContent).toContain("להיכנס");
  });
});

describe("quick presses", () => {
  it("on an agent's switches end as the screen says", async () => {
    const s = await full();
    await s.key({ edit: true, photos: true });
    const p = await phone(s.owner, "/settings");
    p.onTheWay = async () => { await wait(40); };
    await p.tap('[data-a="agent"]');
    p.press('[data-a="permit"][data-v="photos"]'); p.press('[data-a="permit"][data-v="edit"]');
    await p.settle(150);
    expect((await s.owner.ok("GET", "/closet/people")).agents[0]).toMatchObject({ edit: false, photos: false });
    expect(p.$$('[data-a="permit"]').map((x) => x.getAttribute("aria-checked"))).toEqual(["false", "false"]);
  });
  it("on days without a repeat all count, for one type and for another", async () => {
    const s = await full(), p = await phone(s.owner, "/settings");
    p.onTheWay = async () => { await wait(30); };
    await p.tap('[data-a="gap"][data-t="shoes"]');
    for (let i = 0; i < 3; i++) p.press('[aria-label="יותר ימים"]');
    p.press("#x"); p.press('[data-a="gap"][data-t="hat"]'); p.press('[aria-label="יותר ימים"]');
    await p.settle(150);
    expect((await s.now()).preferences.gaps).toMatchObject({ shoes: 3, hat: 1 });
    expect(p.$("#gapb b")!.textContent).toBe("יום אחד");
    p.onTheWay = async () => 503; await p.tap('[aria-label="יותר ימים"]');
    expect(p.$("#gapb b")!.textContent).toBe("יום אחד"); // refused, so it shows what is kept
  });
  it("on a garment's details do not undo each other, and only a refused one goes back", async () => {
    const s = await full(), p = await phone(s.owner, "/closet"), id = s.g.white.id;
    let n = 0;
    await p.tap("#mode"); await p.tap(`.tile[data-id="${id}"]`);
    p.onTheWay = async () => { await wait(30); };
    for (const c of ["blue", "green", "red"]) p.press(`[data-f="colors"][data-v="${c}"]`);
    await p.settle(150);
    expect((await s.owner.ok("GET", `/garments/${id}`)).colors).toEqual(["white", "blue", "green", "red"]);
    p.onTheWay = async (m) => { if (m === "PATCH" && ++n === 1) return 409; };
    p.press('[data-f="dressiness"][data-v="5"]'); p.press('[data-f="warmth"][data-v="4"]');
    await p.settle(100);
    expect(await s.owner.ok("GET", `/garments/${id}`)).toMatchObject({ dressiness: 3, warmth: 4 });
    expect(p.$('[data-field="dressiness"] .pips')!.getAttribute("aria-label")).toBe("3 מתוך 5");
  });
});

describe("a garment", () => {
  it("that was deleted from another phone goes from this one too", async () => {
    const s = await full(), p = await phone(s.owner, "/closet");
    await p.tap("#mode"); await p.tap(`.tile[data-id="${s.g.white.id}"]`);
    await s.owner.ok("DELETE", `/garments/${s.g.white.id}`);
    await p.tap('[data-a="delete"]'); await p.tap('[data-a="delete-yes"]');
    expect(p.$(`.tile[data-id="${s.g.white.id}"]`)).toBeNull();
  });
  it("keeps its photo, and its place in the wash, until the new photo gets a yes", async () => {
    const s = await full(), id = s.g.white.id, before = s.g.white.photo.url;
    await s.owner.ok("PATCH", `/garments/${id}`, { state: "wash" });
    const p = await phone(s.owner, "/closet"), again = async () => { await p.tap(`.tile[data-id="${id}"]`); await p.tap('[data-a="new-photo"]'); await p.give(await photo()); for (let i = 0; i < 40 && !p.$('[data-a="approve"]'); i++) await p.settle(); };
    await p.tap("#mode"); await again();
    expect((await s.owner.ok("GET", `/garments/${id}`)).photo.url).toBe(before);
    await p.tap('nav [data-v="closet"]'); // left without a yes
    expect((await s.now()).garments).toHaveLength(5);
    expect((await s.owner.ok("GET", `/garments/${id}`)).photo.url).toBe(before);
    await again(); await p.tap('[data-a="approve"]');
    const g = await s.owner.ok("GET", `/garments/${id}`);
    expect(g.photo.url).not.toBe(before);
    expect(g.state).toBe("wash");
    expect((await s.now()).garments).toHaveLength(5);
  });
  it("that waits because it looks like another is asked about, also from the closet", async () => {
    const s = await full(), same = await photo({ seed: 901 });
    await s.add({ name: "הישנה", type: "bag", colors: ["brown"] }, same);
    const k = await s.key({ edit: true }), r = await k.use("add_garment", { type: "bag", colors: ["brown"], warmth: 3, dressiness: 3 });
    expect(await (await fetch(s.base + new URL(r.upload.orSendTheFile.url).pathname, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: same as BodyInit })).json()).toMatchObject({ waits: true });
    const p = await phone(s.owner, "/closet");
    await p.tap("#mode"); await p.tap(`.tile[data-id="${r.garment.id}"]`); await p.tap('[data-a="approve-waiting"]');
    expect(p.$("#st")!.textContent).toBe("זה אותו בגד?");
    await p.tap('[data-a="another-garment"]');
    expect(p.$(`.tile[data-id="${r.garment.id}"] .tag`)).toBeNull();
  });
  it("is found by the words people use, whatever their ending", async () => {
    const s = await closet();
    await s.add({ subtype: "shirt", colors: ["white"] }); await s.add({ type: "bottom", subtype: "wide", colors: ["black"] }); await s.add({ type: "dress", colors: ["blue"], name: "Zara summer" });
    const p = await phone(s.owner, "/closet"), n = async (q: string) => { await p.tap("#fbtn"); await p.type("#ft", q); await p.tap("#fgo"); return p.$$(".tile").length; };
    await p.tap("#mode");
    for (const [q, count] of [["חולצה לבנה", 1], ["לבן", 1], ["מכנסיים שחורים", 1], ["שמלה כחולה", 1], ["zara", 1], ["חולצה שחורה", 0], ["", 3]] as const) expect(await n(q), q).toBe(count);
  });
});

it("a closet with dresses, shoes and a bag can make a whole set from the first screen", async () => {
  const s = await closet(), dress = await s.add({ type: "dress", styles: [] }), shoes = await s.add({ type: "shoes", styles: [] }), bag = await s.add({ type: "bag", styles: [] }), p = await phone(s.owner);
  for (const [t, g] of [["dress", dress], ["shoes", shoes], ["bag", bag]] as const) { await p.tap(`.add[data-t="${t}"]`); await p.tap(`[data-a="pick"][data-id="${g.id}"]`); }
  expect((await s.owner.ok("GET", "/closet")).choice).toEqual({ dress: dress.id, shoes: shoes.id, bag: bag.id });
  expect(p.$<HTMLButtonElement>("#wear")!.disabled).toBe(false);
});
it("keeps the place of someone who uses a keyboard or a screen reader", async () => {
  const s = await full(), p = await phone(s.owner), at = () => p.doc.activeElement as HTMLElement;
  p.$('[data-a="swap"][data-t="top"]')!.focus();
  await p.tap('[data-a="swap"][data-t="top"]'); expect(at().id).toBe("st");
  await p.tap(`[data-a="pick"][data-id="${s.g.black.id}"]`); expect(at().dataset).toMatchObject({ a: "swap", t: "top" });
  await p.tap('nav [data-v="closet"]'); expect(at().id).toBe("v"); expect(p.doc.title).toBe("הארון · D-Aron");
});

