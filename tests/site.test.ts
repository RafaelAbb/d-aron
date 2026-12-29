import { afterEach, describe, expect, it } from "vitest";
import { closet, forecast, photo, TODAY, type Browser } from "./helpers.ts";
import { Phone } from "./phone.ts";

const phones: Phone[] = [];
const phone = async (b: Browser, path = "/") => { const p = new Phone(b); phones.push(p); return p.open(path); };
afterEach(() => { for (const p of phones.splice(0)) { expect(p.problems).toEqual([]); p.close(); } });
/** A closet with one of each: enough for a whole set and a change in it. */
async function full(o: Parameters<typeof closet>[0] = {}) {
  const s = await closet(o), a = (d: object) => s.add({ styles: ["casual"], ...d });
  const g = { white: await a({ name: "חולצה לבנה" }), red: await a({ name: "חולצה אדומה", colors: ["red"] }), jeans: await a({ type: "bottom", subtype: "jeans", colors: ["denim"], name: "ג'ינס" }), green: await a({ type: "bottom", subtype: "wide", colors: ["green"], name: "מכנסיים ירוקים" }), shoes: await a({ type: "shoes", subtype: "sneakers", name: "סניקרס" }) };
  await s.owner.ok("PUT", "/choice", { top: g.white.id, bottom: g.jeans.id, shoes: g.shoes.id });
  return { ...s, g };
}

describe("today", () => {
  it("shows the chosen set, changes only the garment that is pressed, and first offers only what fits", async () => {
    const s = await full(), p = await phone(s.owner);
    expect(p.$$("#sl .g").map((x) => x.dataset.s).sort()).toEqual(["bottom", "shoes", "top"]);
    await p.tap('[data-a="swap"][data-t="bottom"]');
    expect(p.$("#app")!.hasAttribute("inert")).toBe(true);
    expect(p.$("#rest")).toBeNull(); // white goes with both
    await p.tap(`[data-a="pick"][data-id="${s.g.green.id}"]`);
    expect((await s.owner.ok("GET", "/closet")).choice).toEqual({ top: s.g.white.id, bottom: s.g.green.id, shoes: s.g.shoes.id });
    await p.tap('[data-a="swap"][data-t="top"]');
    expect(p.$("#rest")!.hidden).toBe(true); // red with green
    expect(p.$("#rest")!.textContent).toContain("חולצה אדומה");
    await p.tap('[data-a="show-all"]');
    expect(p.$("#rest")!.hidden).toBe(false);
    p.$("#veil")!.dispatchEvent(new p.dom.window.Event("click"));
    expect(p.doc.body.classList.contains("open")).toBe(false);
  });
  it("keeps the day when it was worn, takes it back, and shows the history", async () => {
    const s = await full(), p = await phone(s.owner);
    await p.tap("#wear");
    expect((await s.owner.ok("GET", "/closet")).history).toEqual([{ date: TODAY, outfit: { top: s.g.white.id, bottom: s.g.jeans.id, shoes: s.g.shoes.id } }]);
    expect(p.$("#wear")!.textContent).toContain("נשמר בהיסטוריה");
    await p.tap('[data-a="history"]');
    expect(p.$$(".hrow")).toHaveLength(1);
    await p.tap("#x");
    await p.tap("#wear");
    expect((await s.owner.ok("GET", "/closet")).history).toEqual([]);
  });
  it("explains the set by tags, and says plainly when there are no instructions", async () => {
    const s = await full(), p = await phone(s.owner);
    await p.tap('[data-a="about-set"]');
    expect(p.$("#in")!.textContent).toContain("הסט מתאים");
    expect(p.$("#in")!.textContent).toContain("עוד אין הוראות");
    await p.tap('#in [data-a="instruction"]');
    await p.type("#rt", "קר לי מהר");
    await p.tap('[data-a="save-instruction"]');
    expect((await s.owner.ok("GET", "/closet")).preferences.instructions).toEqual(["קר לי מהר"]);
  });
  it("asks how it is outside when there is no forecast, and claims no numbers", async () => {
    const p = await phone((await full({ weather: null })).owner);
    await p.tap("#wx"); await p.tap('[data-v="cold"]');
    expect(p.$("#in")!.textContent).toContain("כדאי שכבה עליונה");
    expect(p.$("#in")!.textContent).not.toMatch(/\d/);
    expect(p.$("#wx")!.textContent).toContain("קר"); expect(p.$("#wn")!.textContent).toBe("קר היום, ואין בסט ג'קט"); expect(p.$("#wl")!.textContent).toBe("קר היום, ואין בסט ג'קט");
    const q = await phone((await full({ weather: forecast(8, 19, 70) })).owner);
    expect(q.$("#wx")!.textContent).toContain("8°–19°");
    await q.tap("#wx");
    expect(q.$("#in")!.textContent).toContain("סיכוי של 70% לגשם");
  });
  it("lets a rainy day choose and draw: what suits it comes first, the rest is marked, and the set says what it lacks", async () => {
    const s = await full({ weather: forecast(12, 16, 80) }), boots = await s.add({ type: "shoes", colors: ["black"], rain: true, name: "מגפיים", styles: ["casual"] }), loafers = await s.add({ type: "shoes", colors: ["brown"], name: "מוקסינים", styles: ["casual"] }), p = await phone(s.owner);
    expect(p.$("#wn")!.textContent).toBe("צפוי גשם: אין בסט ג'קט, והנעליים לא מסומנות לגשם");
    await p.tap('[data-a="swap"][data-t="shoes"]');
    const offered = p.$$('#in .tray [data-a="pick"]').filter((x) => x.dataset.id);
    expect(offered.map((x) => x.dataset.id)).toEqual([boots.id, loafers.id]);
    expect(offered.map((x) => x.querySelector(".note")?.textContent ?? "")).toEqual(["", "לא לגשם"]);
    await p.tap(offered[1]!); await p.settle(60);
    expect((await s.owner.ok("GET", "/closet")).choice.shoes).toBe(loafers.id);
    await p.tap('[data-a="draw"]'); await p.settle(80);
    expect((await s.owner.ok("GET", "/closet")).choice.shoes).toBe(boots.id);
    expect(p.$("#wn")!.textContent).toBe("צפוי גשם: אין בסט ג'קט"); expect(p.$("#dn")!.textContent).toContain("אין בסט ג'קט"); expect(p.$("#wl")!.textContent).toBe(""); // the card says it
    await p.tap("#wx"); expect(p.$("#in")!.textContent).toContain("הוא לא חוסם אף בגד");
  });
  it("shows an outline for each kind that the closet has none of, and adds that kind from it", async () => {
    const s = await full(), p = await phone(s.owner), seen = () => p.$$("#sl .lack").map((x) => x.textContent);
    expect(seen()).toEqual(["חסר ג'קט", "חסר כובע", "חסר תיק"]); expect(p.$(".zone.add")).toBeNull();
    await p.tap('.lack[data-t="outer"]');
    expect(p.dom.window.location.pathname).toBe("/add"); expect(p.$("#ad")!.textContent).toContain("מוסיפים ג'קט");
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); expect(p.$('#fb [data-f="type"][data-v="outer"]')!.getAttribute("aria-pressed")).toBe("true");
    await p.tap("#x"); await p.tap('nav [data-v="closet"]'); await p.tap('nav [data-v="add"]'); expect(p.$("#ad")!.textContent).not.toContain("מוסיפים"); // forgotten when they leave
    await p.tap('nav [data-v="closet"]'); expect(p.$$("#lk .lack").map((x) => x.dataset.t)).toEqual(["dress", "outer", "hat", "bag"]);
    await p.tap('[data-a="cat"][data-v="top"]'); expect(p.$("#lk")!.textContent).toBe("");
    await p.tap('[data-a="cat"][data-v="acc"]'); expect(p.$$("#lk .lack").map((x) => x.dataset.t)).toEqual(["hat", "bag"]);
    await p.tap("#fbtn"); await p.type("#ft", "אין כזה"); await p.tap("#fgo"); expect(p.$(".lack")).toBeNull(); // what a filter hides is not missing
  });
  it("starts the asked kind afresh: a photo that was left is dropped, and the next garment is of any kind", async () => {
    const p = await phone((await full()).owner, "/add");
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); await p.tap('#fb [data-f="type"][data-v="top"]'); await p.tap("#x");
    await p.tap('nav [data-v="today"]'); await p.tap('.lack[data-t="hat"]');
    expect(p.$("#ad .shot")).toBeNull(); expect(p.$("#ad")!.textContent).toContain("מוסיפים כובע");
    await p.tap('[data-a="gallery"]'); await p.give(await photo());
    const pressed = () => p.$$('#fb [data-f="type"][aria-pressed="true"]').map((x) => x.dataset.v);
    expect(pressed()).toEqual(["hat"]);
    await p.tap('#fb [data-f="colors"][data-v="beige"]'); await p.tap('#fb [data-f="warmth"][data-v="1"]'); await p.tap('#fb [data-f="dressiness"][data-v="2"]');
    await p.tap('[data-a="save-new"]'); for (let i = 0; i < 100 && !p.$('[data-a="approve"]'); i++) await p.settle(20);
    await p.tap('[data-a="approve"]'); for (let i = 0; i < 100 && !p.$('[data-a="another"]'); i++) await p.settle(20);
    await p.tap('[data-a="another"]'); expect(p.$("#ad")!.textContent).not.toContain("מוסיפים");
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); expect(pressed()).toEqual([]);
  });
  it("draws no outline over a hat or a bag that is in the set", async () => {
    const s = await full(), hat = await s.add({ type: "hat", colors: ["beige"] }), now = (await s.owner.ok("GET", "/closet")).choice;
    await s.owner.ok("PUT", "/choice", { ...now, hat: hat.id });
    expect((await phone(s.owner)).$$("#sl .lack").map((x) => x.dataset.t)).toEqual(["outer"]);
  });
  it("asks whether it is good in rain only on shoes and jackets", async () => {
    const s = await full(), p = await phone(s.owner, "/closet"); await p.tap("#mode");
    await p.tap(`.tile[data-id="${s.g.jeans.id}"]`); expect(p.$('[data-field="rain"]')).toBeNull(); await p.tap("#x");
    await p.tap(`.tile[data-id="${s.g.shoes.id}"]`); await p.tap('[data-a="open-field"][data-f="rain"]'); await p.tap('[data-a="set"][data-f="rain"][data-v="true"]');
    expect((await s.owner.ok("GET", `/garments/${s.g.shoes.id}`)).rain).toBe(true);
  });
  it("does not call a kind missing when it is in the wash or waits for its photo, and shows a guest no outlines", async () => {
    const s = await full({ weather: forecast(12, 16, 80) }), coat = await s.add({ type: "outer", name: "מעיל" }), p = await phone(s.owner), g = await phone(await s.guest());
    expect(g.$(".lack")).toBeNull(); expect(g.$("#wn")).toBeNull(); expect(p.$("#wn")!.textContent).not.toBe("");
    expect(p.$('#sl .lack[data-t="outer"]')).toBeNull(); expect(p.$('.zone.add[data-t="outer"]')).not.toBeNull();
    await s.owner.ok("PATCH", `/garments/${coat.id}`, { state: "wash" }); await s.owner.ok("POST", "/garments", { type: "hat", colors: ["beige"], warmth: 1, dressiness: 2 });
    await p.open("/"); expect(p.$$("#sl .lack").map((x) => x.textContent)).toEqual(["הג'קט בכביסה", "חסר תיק"]);
    await p.tap(".lack.wash"); expect(p.dom.window.location.pathname).toBe("/closet"); expect(p.$("#list")!.textContent).toContain("מעיל");
    await g.tap('nav [data-v="closet"]'); expect(g.$(".lack")).toBeNull();
  });
  it("starts an empty closet with one clear step", async () => {
    const p = await phone((await closet()).owner);
    expect(p.text).toContain("הארון עוד ריק");
    await p.tap(".start .go");
    expect(p.dom.window.location.pathname).toBe("/add");
  });
});

describe("the closet", () => {
  it("filters by kind, colour, place and words", async () => {
    const s = await full(), p = await phone(s.owner, "/closet"), names = () => p.$$(".tile b").map((x) => x.textContent);
    await p.tap("#mode");
    expect(names()).toHaveLength(5);
    await p.tap('[data-a="cat"][data-v="top"]'); expect(names()).toHaveLength(2);
    await p.tap("#fbtn"); await p.tap('[data-a="f-color"][data-v="red"]'); expect(p.$("#fgo")!.textContent).toBe("להציג בגד אחד"); await p.tap("#fgo");
    expect(names()).toEqual(["חולצה אדומה"]);
    await p.tap("#fbtn"); await p.type("#ft", "אין כזה"); await p.tap("#fgo"); expect(p.text).toContain("אין כאן בגדים");
    await p.tap('[data-a="clear-filter"]'); expect(names()).toHaveLength(2);
  });
  it("changes every detail by a press, and the server has it", async () => {
    const s = await full(), p = await phone(s.owner, "/closet"), id = s.g.white.id, set = async (f: string, v: string) => { await p.tap(`[data-a="open-field"][data-f="${f}"]`); await p.tap(`[data-a="set"][data-f="${f}"][data-v="${v}"]`); };
    await p.tap("#mode"); await p.tap(`.tile[data-id="${id}"]`);
    await set("colors", "blue"); await set("pattern", "stripes"); await set("warmth", "4"); await set("dressiness", "5"); await set("styles", "evening"); await set("cut", "slim"); await set("subtype", "tshirt");
    await p.tap('[data-a="open-field"][data-f="note"]'); await p.type('[data-in="note"]', "קצת קצר", "change");
    await p.tap('[data-a="state"][data-v="wash"]');
    expect(await s.owner.ok("GET", `/garments/${id}`)).toMatchObject({ colors: ["white", "blue"], pattern: "stripes", warmth: 4, dressiness: 5, styles: ["casual", "evening"], cut: "slim", subtype: "tshirt", note: "קצת קצר", state: "wash" });
    await p.tap('[data-a="open-field"][data-f="colors"]'); await p.tap('[data-f="colors"][data-v="white"]'); await p.tap('[data-f="colors"][data-v="blue"]');
    expect((await s.owner.ok("GET", `/garments/${id}`)).colors).toEqual(["blue"]); // the last one stays
    await p.tap('[data-a="show-photo"][data-v="both"]'); expect(p.$(".ba")).toBeTruthy();
    await p.tap('[data-a="show-photo"][data-v="original"]'); expect((await s.owner.ok("GET", `/garments/${id}`)).photo.kind).toBe("original");
  });
  it("puts a garment in the set, and asks before it deletes one", async () => {
    const s = await full(), p = await phone(s.owner, "/closet");
    await p.tap("#mode"); await p.tap(`.tile[data-id="${s.g.red.id}"]`); await p.tap("#into");
    expect(p.dom.window.location.pathname).toBe("/");
    expect((await s.owner.ok("GET", "/closet")).choice.top).toBe(s.g.red.id);
    await p.tap('nav [data-v="closet"]'); await p.tap(`.tile[data-id="${s.g.red.id}"]`);
    await p.tap('[data-a="delete"]'); await p.tap('[data-a="delete-no"]'); await p.tap('[data-a="delete"]'); await p.tap('[data-a="delete-yes"]');
    expect((await s.owner.call("GET", `/garments/${s.g.red.id}`)).status).toBe(404);
    expect(p.$$(".tile")).toHaveLength(4);
  });
  it("shows names and notes as text, whoever wrote them", async () => {
    const s = await full(), k = await s.key({ edit: true }), evil = `<img src=x onerror="window.hacked=1">"'&`;
    await k.use("update_garment", { garment: s.g.white.id, name: evil, note: evil });
    await s.owner.ok("PATCH", "/preferences", { instructions: [evil] });
    for (const path of ["/", "/closet", "/settings"]) {
      const p = await phone(s.owner, path);
      if (path === "/") { await p.tap('[data-a="about-set"]'); await p.tap(`#in [data-id="${s.g.white.id}"]`); expect(p.$("#st")!.textContent).toBe(evil); }
      if (path === "/closet") await p.tap("#mode");
      expect(p.$('img[src="x"]'), path).toBeNull();
      expect((p.dom.window as unknown as { hacked?: number }).hacked).toBeUndefined();
      expect(p.text).toContain("onerror");
    }
  });
});

