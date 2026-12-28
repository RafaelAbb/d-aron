import { afterEach, describe, expect, it } from "vitest";
import { closet, PASSWORD, photo, server, type Browser } from "./helpers.ts";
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

describe("adding", () => {
  const fill = async (p: Phone, v: Record<string, string>) => { for (const [f, x] of Object.entries(v)) await p.tap(`#fb [data-f="${f}"][data-v="${x}"]`); };
  const ready = async (p: Phone) => { for (let i = 0; i < 60 && !p.$('[data-a="approve"]'); i++) await p.settle(); };
  it("goes from a photo to the closet: a form by pressing, the background off, and a yes", async () => {
    const s = await closet(), p = await phone(s.owner, "/add");
    await p.tap('[data-a="gallery"]'); await p.give(await photo());
    expect(p.$("#ff")!.textContent).toContain("חסר: סוג, צבע, חום, אלגנטיות");
    expect(p.$("#ff")!.textContent).toContain("עותק מוקטן");
    expect((await s.owner.ok("GET", "/closet")).garments).toEqual([]); // nothing is sent before the form is saved
    await fill(p, { type: "outer", subtype: "coat", colors: "black", warmth: "5", dressiness: "3", styles: "work" });
    expect(p.$<HTMLInputElement>("#fn")!.placeholder).toBe("מעיל, שחור");
    await p.tap('[data-a="save-new"]'); await ready(p);
    expect((await s.owner.ok("GET", "/closet")).garments[0]).toMatchObject({ state: "waiting", photo: { kind: "clean" } });
    await p.tap('[data-a="toggle-original"]'); await p.tap('[data-a="toggle-original"]');
    await p.tap('[data-a="fix"]');
    const r = p.$<HTMLInputElement>("#rr")!; r.value = "5"; r.dispatchEvent(new p.dom.window.Event("input"));
    await p.tap('[data-a="fix-save"]');
    await p.tap('[data-a="approve"]');
    expect((await s.owner.ok("GET", "/closet")).garments[0]).toMatchObject({ state: "in", name: "מעיל, שחור", photo: { kind: "clean" } });
    await p.settle();
    expect(p.text).toContain("הבגד בארון");
    await p.tap('[data-a="another"]'); expect(p.$('[data-a="camera"]')).toBeTruthy();
  });
  it("asks about a garment that looks like one that is there, and merges only on a yes", async () => {
    const s = await closet(), same = await photo({ seed: 900 }), old = await s.add({ name: "הישנה" }, same), p = await phone(s.owner, "/add");
    const add = async () => { await p.tap('[data-a="gallery"]'); await p.give(same); await fill(p, { type: "top", colors: "white", warmth: "2", dressiness: "3" }); await p.tap('[data-a="save-new"]'); await ready(p); await p.tap('[data-a="approve"]'); };
    await add(); expect(p.$("#st")!.textContent).toBe("זה אותו בגד?");
    await p.tap('[data-a="same-garment"]');
    expect((await s.owner.ok("GET", "/closet")).garments.map((g: { id: string }) => g.id)).toEqual([old.id]);
    await p.tap('[data-a="another"]'); await add(); await p.tap('[data-a="another-garment"]');
    expect((await s.owner.ok("GET", "/closet")).garments).toHaveLength(2);
  });
  it("keeps the garment when the cleaning fails, and says why", async () => {
    const s = await closet({ cleaner: { name: "broken", cut: async () => { throw new Error("secret detail /data/x"); } } }), p = await phone(s.owner, "/add");
    await p.tap('[data-a="gallery"]'); await p.give(await photo()); await fill(p, { type: "bag", colors: "brown", warmth: "3", dressiness: "3" });
    await p.tap('[data-a="save-new"]'); await ready(p);
    expect(p.text).not.toContain("secret");
    await p.tap('[data-a="approve"]');
    expect((await s.owner.ok("GET", "/closet")).garments[0]).toMatchObject({ state: "in", photo: { kind: "original" } });
  });
});

describe("settings, people and doors", () => {
  it("sets the city, days, instructions, an agent and an invitation", async () => {
    const s = await full(), p = await phone(s.owner, "/settings"), prefs = async () => (await s.owner.ok("GET", "/closet")).preferences;
    await p.tap('[data-a="gap"][data-t="shoes"]'); await p.tap('[aria-label="יותר ימים"]'); await p.tap('[aria-label="יותר ימים"]'); await p.settle(450);
    expect((await prefs()).gaps.shoes).toBe(2);
    await p.tap("#x");
    await p.tap('[data-a="instruction"][data-v="new"]'); await p.tap('[data-a="example"]'); await p.tap('[data-a="save-instruction"]');
    await p.tap('[data-a="instruction"][data-v="0"]'); await p.tap('[data-a="delete-instruction"]'); expect((await prefs()).instructions).toEqual([]);
    await p.tap('[data-a="city"]'); await p.type("#cq", "חיפה"); await p.settle(400); await p.tap('[data-a="pick-city"]'); expect((await prefs()).city).toBe("חיפה");
    await p.tap('[data-a="new-agent"]'); await p.type("#nm", "עוזר"); await p.tap('[data-a="make-agent"]');
    expect(p.$("#in .key")!.textContent).toMatch(/^\S{30,}$/);
    await p.tap("#x"); await p.tap('[data-a="agent"]'); await p.tap('[data-v="edit"]'); await p.tap('[data-v="photos"]');
    expect((await s.owner.ok("GET", "/closet/people")).agents[0]).toMatchObject({ name: "עוזר", edit: true, photos: true });
    await p.tap('[data-a="remove-agent"]'); expect((await s.owner.ok("GET", "/closet/people")).agents).toEqual([]);
    await p.tap('[data-a="invite"]'); await p.type("#nm", "חברה"); await p.tap('[data-a="make-invite"]');
    const link = new URL(p.$("#in .key")!.textContent!).pathname, v = await phone(s.browser(), link);
    await v.type('[name="name"]', "אורחת"); await v.type('[name="email"]', "guest@example.com"); await v.type('[name="password"]', PASSWORD); await v.submit("form");
    await p.open("/settings");
    expect(p.$("#c-people")!.textContent).toContain("אורחת");
    await p.tap('[data-a="remove-person"]'); await p.tap('[data-a="sure"]');
    expect(p.$("#c-people")!.textContent).not.toContain("אורחת");
  });
  it("lets a guest look, with nothing to press that changes the closet", async () => {
    const s = await full(), g = await s.guest(), p = await phone(g);
    expect(p.text).toContain("הארון של בעלים");
    expect(p.$('nav [data-v="add"]')).toBeNull();
    expect(p.$('[data-a="swap"]')).toBeNull();
    await p.tap('nav [data-v="closet"]'); await p.tap("#mode"); await p.tap(".tile");
    expect(p.$$("#sheet [data-a]").map((x) => x.dataset.a).filter((a) => a !== "sway")).toEqual([]);
    expect(p.$("#sheet")!.textContent).not.toContain("הערה");
  });
  it("signs in and out, with one answer to every wrong try", async () => {
    const s = await full(), b = s.browser(), p = await phone(b, "/sign-in");
    await p.type('[name="email"]', "owner@example.com"); await p.type('[name="password"]', "wrong wrong wrong"); await p.submit("form");
    const said = p.$(".down")!.textContent;
    expect(said).toBeTruthy();
    await p.type('[name="email"]', "nobody@example.com"); await p.type('[name="password"]', "wrong wrong wrong"); await p.submit("form");
    expect(p.$(".down")!.textContent).toBe(said);
    await p.type('[name="email"]', "owner@example.com"); await p.type('[name="password"]', PASSWORD); await p.submit("form");
    expect((await b.ok("GET", "/me")).person.email).toBe("owner@example.com");
    await p.open("/settings"); await p.tap('[data-a="sign-out"]');
    expect((await b.call("GET", "/me")).status).toBe(401);
  });
  it("sets up a new server through its one-time address", async () => {
    const s = await server(), b = s.browser(), p = await phone(b, s.setupPath!);
    await p.type('[name="name"]', "ראשונה"); await p.type('[name="email"]', "first@example.com"); await p.type('[name="password"]', PASSWORD); await p.submit("form");
    expect((await b.ok("GET", "/me")).serverAdmin).toBe(true);
    expect((await s.browser().call("POST", s.setupPath!, { name: "x", email: "x@example.com", password: PASSWORD })).status).toBeGreaterThanOrEqual(400);
  });
  it("takes one photo through a one-time link, with no sign-in", async () => {
    const s = await closet(), k = await s.key({ edit: true }), r = await k.use("add_garment", { type: "top", colors: ["blue"], warmth: 2, dressiness: 2 }), p = await phone(s.browser(), new URL(r.upload.openOnAPhone).pathname);
    expect(p.text).toContain("חולצה, כחול");
    await p.tap('[data-a="up-gallery"]'); await p.give(await photo());
    expect(p.text).toContain("הבגד בארון");
    expect((await s.owner.ok("GET", `/garments/${r.garment.id}`)).photo).toBeTruthy();
  });
});
