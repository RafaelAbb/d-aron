// Photos, settings, fingers and keys: what a second reading of the site found, each kept right.
import { afterEach, describe, expect, it } from "vitest";
import { closet, fakeCleaner, forecast, PASSWORD, photo, type Browser } from "./helpers.ts";
import { full, onScreen, Phone, wait } from "./phone.ts";

const phones: Phone[] = [];
const phone = async (b: Browser, path = "/") => { const p = new Phone(b); phones.push(p); return p.open(path); };
afterEach(() => { for (const p of phones.splice(0)) { expect(p.problems).toEqual([]); p.close(); } });

const FORM = [["type", "bag"], ["colors", "brown"], ["warmth", "3"], ["dressiness", "3"]] as const;
const fillForm = async (p: Phone) => { for (const [f, v] of FORM) await p.tap(`#fb [data-f="${f}"][data-v="${v}"]`); };
const until = async (p: Phone, s: string) => { for (let i = 0; i < 60 && !p.$(s); i++) await p.settle(); return p.$(s)!; };
describe("photos and the closet", () => {
  const slow = { name: "slow", cut: async (x: Buffer, sig: AbortSignal) => { await wait(300); return fakeCleaner.cut(x, sig); } };
  it("a refused way out of the closet, and a refused type, leave the garment in its set", async () => {
    const s = await full(), p = await phone(s.owner, "/closet");
    await p.tap("#mode"); await p.tap(`.tile[data-id="${s.g.white.id}"]`);
    p.onTheWay = async (m) => (m === "PATCH" ? 503 : undefined);
    await p.tap('[data-a="state"][data-v="out"]'); expect(p.$("#into")!.textContent).toBe("בסט של היום");
    await p.tap('[data-a="open-field"][data-f="type"]'); await p.tap('[data-f="type"][data-v="outer"]'); expect(p.$("#into")!.textContent).toBe("בסט של היום");
  });
  it("leaving during the cleaning loses nothing and says nothing wrong: a new garment gets its picture, a new photo is dropped", async () => {
    const s = await full({ cleaner: slow }), p = await phone(s.owner, "/add");
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); await fillForm(p);
    p.press('[data-a="save-new"]'); await wait(150); p.press('nav [data-v="closet"]'); await wait(20); p.press("#mode"); await p.settle(100);
    expect(p.$$(".tile")[0]!.querySelector("img")).not.toBeNull();
    await p.tap(`.tile[data-id="${s.g.white.id}"]`); await p.tap('[data-a="new-photo"]');
    const w = p.dom.window, i = p.$<HTMLInputElement>("#pick")!;
    Object.defineProperty(i, "files", { configurable: true, value: [new w.File([(await photo()) as BlobPart], "a.jpg", { type: "image/jpeg" })] });
    p.$("#toast")!.textContent = ""; i.dispatchEvent(new w.Event("change")); await wait(150);
    p.press('nav [data-v="closet"]'); await p.settle(200);
    expect([p.$("#toast")!.textContent, p.$$(".tile").length, (await s.now()).garments.length]).toEqual(["", 6, 6]);
  });
  it("a garment that left the closet can get a new photo, and a photo left without a yes is not taken for another garment", async () => {
    const s = await full(), id = s.g.white.id;
    await s.owner.ok("PATCH", `/garments/${id}`, { state: "out" });
    const p = await phone(s.owner, "/closet");
    await p.tap("#mode"); await p.tap("#fbtn"); await p.tap('[data-a="f-state"][data-v="out"]'); await p.tap("#fgo");
    await p.tap(`.tile[data-id="${id}"]`); await p.tap('[data-a="new-photo"]'); await p.give(await photo()); await p.tap(await until(p, '[data-a="approve"]'));
    expect(await s.owner.ok("GET", `/garments/${id}`)).toMatchObject({ state: "out" });
    expect((await s.owner.ok("GET", `/garments/${id}`)).photo.url).not.toBe(s.g.white.photo.url);
    const { id: _i, state: _s, photo: _p, original: _o, clean: _c, added: _a, lastWorn: _l, daysSinceWorn: _d, ...same } = s.g.black, copy = await s.owner.ok("POST", "/garments", same);
    await s.owner.ok("PUT", `/garments/${copy.id}/photo`, await photo());
    expect((await s.owner.ok("GET", `/garments/${copy.id}/alike`))[0].id).toBe(s.g.black.id);
  });
  it("a late yes does not take the next photo away", async () => {
    const s = await closet(), p = await phone(s.owner, "/add");
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); await fillForm(p); await p.tap('[data-a="save-new"]'); await until(p, '[data-a="approve"]');
    p.onTheWay = async (m) => { if (m === "PATCH") await wait(300); };
    p.press('[data-a="approve"]'); await wait(20); p.press('nav [data-v="closet"]'); await wait(20); p.press('nav [data-v="add"]'); await wait(20);
    p.press('[data-a="gallery"]'); const w = p.dom.window, i = p.$<HTMLInputElement>("#pick")!;
    Object.defineProperty(i, "files", { configurable: true, value: [new w.File([(await photo()) as BlobPart], "b.jpg", { type: "image/jpeg" })] }); i.dispatchEvent(new w.Event("change")); await p.settle(350);
    await fillForm(p); await p.tap('[data-a="save-new"]'); await until(p, '[data-a="approve"]');
    expect((await s.owner.ok("GET", "/closet")).garments.map((g: { state: string }) => g.state).sort()).toEqual(["in", "waiting"]);
  });
  it("after a fix the picture and the words say the same", async () => {
    const s = await closet(), p = await phone(s.owner, "/add");
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); await fillForm(p); await p.tap('[data-a="save-new"]'); await until(p, '[data-a="approve"]');
    await p.tap('[data-a="toggle-original"]'); await p.tap('[data-a="fix"]');
    expect(p.$('[data-c="rb"]')!.getAttribute("aria-valuetext")).toMatch(/^\d+% משמאל, \d+% מלמעלה$/);
    await p.tap('[data-a="fix-save"]');
    expect([p.$("#ht")!.textContent, (await s.owner.ok("GET", "/closet")).garments[0].photo.kind]).toEqual(["הרקע ירד", "clean"]);
  });
  it("asks about rain where the weather does, and a rainy day keeps no set from an agent", async () => {
    const s = await closet({ weather: forecast(12, 16, 80) }), p = await phone(s.owner, "/add"), k = await s.key();
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); await fillForm(p);
    expect(p.$('#fb [data-f="rain"]')).toBeNull();
    await p.tap('#fb [data-f="type"][data-v="shoes"]'); await p.tap('#fb [data-f="rain"][data-v="true"]'); await p.tap('[data-a="save-new"]'); await until(p, '[data-a="approve"]');
    expect((await s.owner.ok("GET", "/closet")).garments[0]).toMatchObject({ type: "shoes", rain: true });
    await p.tap('[data-a="approve"]');
    for (const d of [{ type: "top" }, { type: "bottom", colors: ["denim"] }]) await s.add({ styles: ["casual"], ...d });
    const r = await k.use("match_sets");
    expect(r).toMatchObject({ found: 1, sets: [{ suitsTheDay: false, noLayer: expect.any(String) }], few: { inTheClosetNow: { outer: 0 } } });
    expect(r.sets[0].notForToday).toBeUndefined(); expect(r.few.ifLeftOut).not.toHaveProperty("weather");
  });
  it("finds a skirt and not trousers, whatever apostrophe the phone types", async () => {
    const s = await full(), skirt = await s.add({ type: "bottom", subtype: "skirt", colors: ["black"] }), p = await phone(s.owner, "/closet"), ids = async (q: string) => { await p.tap("#fbtn"); await p.type("#ft", q); await p.tap("#fgo"); return p.$$(".tile").map((x) => x.dataset.id); };
    await p.tap("#mode");
    expect(await ids("חצאית")).toEqual([skirt.id, s.g.beige.id]); // nobody said which kind the beige one is
    for (const q of ["ג'ינס", "ג׳ינס", "ג’ינס"]) expect(await ids(q), q).toEqual([s.g.jeans.id]);
  });
  it("a name that was made from the colours follows them, and one that a person wrote stays", async () => {
    const s = await closet(), made = await s.add({ name: "" }), own = await s.add({ name: "החגיגית" });
    expect((await s.owner.ok("PATCH", `/garments/${made.id}`, { colors: ["black"] })).name).toContain("שחור");
    expect((await s.owner.ok("PATCH", `/garments/${own.id}`, { colors: ["black"] })).name).toBe("החגיגית");
  });
  it("says what to do when everything is in the wash", async () => {
    const s = await closet(), g = await s.add(); await s.owner.ok("PATCH", `/garments/${g.id}`, { state: "wash" });
    const p = await phone(s.owner); expect(p.text).toContain("אין עכשיו בגדים בארון"); expect(p.text).not.toContain("לחיצה על פלוס");
  });
});
describe("settings", () => {
  it("a refused permission shows what the server has, also after the page was read again", async () => {
    const s = await full(); await s.key({ edit: true }); const p = await phone(s.owner, "/settings"), says = () => p.$('[data-a="permit"][data-v="edit"]')!.getAttribute("aria-checked");
    await p.tap('[data-a="agent"]'); await p.tap('[data-a="permit"][data-v="edit"]'); await p.tap("#x");
    await p.tap('nav [data-v="today"]'); await p.tap('[data-a="tab"][data-v="settings"]'); await p.tap('[data-a="agent"]');
    p.onTheWay = async (m) => (m === "PATCH" ? 503 : undefined); await p.tap('[data-a="permit"][data-v="edit"]'); expect(says()).toBe("false");
    await p.tap("#x"); expect(p.$('[data-a="agent"] small')!.textContent).not.toContain("עריכה"); await p.tap('[data-a="agent"]'); expect(says()).toBe("false");
  });
  it("signing other devices out, or picking a city, leaves the page where it is, and asks for the late forecast", async () => {
    const s = await full({ weather: null }), other = s.browser(); await other.ok("POST", "/sign-in", { email: "owner@example.com", password: PASSWORD });
    const p = await phone(s.owner, "/settings"), w = p.dom.window as unknown as { scrollY: number; scrollTo(...a: unknown[]): void }, went: unknown[] = [];
    Object.defineProperty(w, "scrollY", { value: 700, configurable: true }); w.scrollTo = (...a) => { went.push(a); };
    const before = p.asked.length; await p.tap('[data-a="sign-out-others"]');
    expect(went.at(-1)).toEqual([0, 700]);
    expect(p.asked.slice(before).some((x) => x.includes("/weather"))).toBe(true);
  });
  it("another closet opens without the filter of this one", async () => {
    const s = await full(), n = await s.neighbour(), g = await n.ok("POST", "/garments", { type: "top", colors: ["red"], warmth: 2, dressiness: 2 });
    await n.ok("PUT", `/garments/${g.id}/photo`, await photo()); await n.ok("PATCH", `/garments/${g.id}`, { state: "in" });
    await s.owner.ok("POST", new URL((await n.ok("POST", "/closet/invitations", { name: "x" })).link).pathname, { join: true });
    const p = await phone(s.owner, "/closet"); await p.tap("#mode"); await p.tap("#fbtn"); await p.tap('[data-a="f-state"][data-v="wash"]'); await p.tap("#x");
    await p.tap('nav [data-v="today"]'); await p.tap('[data-a="tab"][data-v="settings"]'); await p.tap('[data-a="open-closet"]'); await p.tap('nav [data-v="closet"]');
    expect(p.$$(".tile")).toHaveLength(1);
  });
});
describe("fingers and keys", () => {
  const drag = (p: Phone, on: Element, by: number) => { const w = p.dom.window, ev = (t: string, y: number) => { const e = new w.MouseEvent(t, { bubbles: true, clientY: y, clientX: 5 }); Object.defineProperty(e, "pointerId", { value: 1 }); return e; }; on.dispatchEvent(ev("pointerdown", 100)); on.dispatchEvent(ev("pointermove", 100 + by)); on.dispatchEvent(ev("pointerup", 100 + by)); };
  it("a sheet closes by dragging it down, by Escape and by the page behind it, and the page is where it was", async () => {
    const s = await full(), p = await phone(s.owner), open = () => p.doc.body.classList.contains("open"), went: unknown[] = [], w = p.dom.window as unknown as { scrollY: number; scrollTo(...a: unknown[]): void };
    Object.defineProperty(w, "scrollY", { value: 320, configurable: true }); w.scrollTo = (...a) => { went.push(a); };
    const show = async () => { await p.tap('[data-a="history"]'); expect(open()).toBe(true); expect(p.$("#app")!.hasAttribute("inert")).toBe(true); };
    await show(); drag(p, p.$("#grab")!, 40); expect(open()).toBe(true); drag(p, p.$("#grab")!, 140); expect(open()).toBe(false); expect(went.at(-1)).toEqual([0, 320]);
    await show(); p.dom.window.dispatchEvent(new p.dom.window.KeyboardEvent("keydown", { key: "Escape" })); expect(open()).toBe(false);
    await show(); await p.tap("#veil"); expect(open()).toBe(false);
  });
  it("pulling past the top reads everything again, and a short pull does not", async () => {
    const s = await full(), p = await phone(s.owner), w = p.dom.window, pull = async (by: number) => { for (const [t, y] of [["touchstart", 0], ["touchmove", by], ["touchend", by]] as const) { const e = new w.Event(t, { bubbles: true, cancelable: true }); Object.defineProperty(e, "touches", { value: [{ clientX: 0, clientY: y }] }); w.dispatchEvent(e); } await p.settle(); };
    await s.owner.ok("PUT", "/choice", { top: s.g.black.id, bottom: s.g.beige.id, shoes: s.g.shoes.id });
    await pull(60); expect(onScreen(p).top).toBe(s.g.white.id);
    await pull(200); expect(onScreen(p).top).toBe(s.g.black.id);
  });
  it("a detail that was pressed with the keyboard keeps its place", async () => {
    const s = await full(), p = await phone(s.owner, "/closet"), at = () => (p.doc.activeElement as HTMLElement).dataset;
    await p.tap("#mode"); await p.tap(`.tile[data-id="${s.g.white.id}"]`); await p.tap('[data-a="open-field"][data-f="warmth"]');
    const c = p.$('[data-f="warmth"][data-v="4"]')!; c.focus(); await p.tap(c); expect(at()).toMatchObject({ f: "warmth", v: "4" });
    p.$('[data-a="delete"]')!.focus(); await p.tap('[data-a="delete"]'); expect(at().a).toBe("delete-no");
  });
  it("a guest who listens to the page hears what was chosen", async () => {
    const s = await full(), p = await phone(await s.guest());
    expect(p.$$("#sl img").map((x) => x.getAttribute("alt")).sort()).toEqual([s.g.jeans.name, s.g.shoes.name, s.g.white.name].sort());
  });
});
