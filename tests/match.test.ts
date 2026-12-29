import { describe, expect, it } from "vitest";
import { byDay, colorRelation, dayNote, findSets, match, needsLayer, notesOf, put, setOk, varied, whyNot, whySet, type Rules } from "../src/core/match.ts";
import { START_GAPS, type Color, type Day, type Garment, type Type } from "../src/core/words.ts";

let n = 0;
const g = (type: Type, colors: Color[], o: Partial<Garment> = {}): Garment => ({ id: `${type}${++n}`, name: type, type, subtype: "", colors, pattern: "plain", warmth: 2, dressiness: 3, styles: ["casual"], state: "in", rain: false, cut: "", note: "", ...o });
const mild: Day = { min: 16, max: 21, rain: 0 }, cold: Day = { min: 7, max: 13, rain: 0 }, wet: Day = { min: 14, max: 18, rain: 80 }, hot: Day = { min: 24, max: 33, rain: 0 };
const rules = (day: Day | null = mild, worn = {}): Rules => ({ day, gaps: { ...START_GAPS }, worn });

describe("a set", () => {
  const top = g("top", ["white"]), bottom = g("bottom", ["denim"]), shoes = g("shoes", ["white"]);
  it("is whole with a top, a bottom and shoes, or a dress and shoes, and not with less or both", () => {
    expect(whySet([top, bottom, shoes], rules())).toEqual([]);
    expect(whySet([g("dress", ["red"]), shoes], rules())).toEqual([]);
    expect(whySet([top, bottom], rules())).toEqual(["missing"]);
    expect(whySet([g("dress", ["red"]), top, bottom, shoes], rules())).toContain("missing");
  });
  it("needs one style that all of its garments share; one with no style is not held against it", () => {
    const work = g("top", ["white"], { styles: ["work"] });
    expect(whySet([work, bottom, shoes], rules())).toEqual(["style"]);
    expect(whySet([{ ...work, styles: [] }, bottom, shoes], rules())).toEqual([]);
  });
  it("relates its colours: neutrals with anything, neighbours on the wheel together, far ones apart", () => {
    const set = (a: Color, b: Color) => [g("top", [a]), g("bottom", [b]), shoes];
    for (const [a, b] of [["red", "black"], ["blue", "lightblue"], ["blue", "green"], ["pink", "burgundy"], ["red", "purple"], ["yellow", "green"]] as const) expect(whySet(set(a, b), rules()), `${a} ${b}`).toEqual([]);
    for (const [a, b] of [["red", "green"], ["yellow", "purple"], ["red", "blue"], ["orange", "blue"]] as const) expect(whySet(set(a, b), rules()), `${a} ${b}`).toEqual(["color"]);
    expect([colorRelation(set("white", "black")), colorRelation(set("red", "black")), colorRelation(set("pink", "red")), colorRelation(set("blue", "green")), colorRelation(set("red", "green"))]).toEqual(["neutral", "one", "tones", "neighbours", "far"]);
  });
  it("does not look at dressiness or pattern yet", () => {
    expect(whySet([g("top", ["white"], { dressiness: 5, pattern: "stripes" }), g("bottom", ["denim"], { dressiness: 1, pattern: "checks" }), shoes], rules())).toEqual([]);
  });
});

describe("a day", () => {
  it("asks for a layer when it is cold, when it changes a lot, and in the rain unless it is hot", () => {
    expect([cold, { min: 15, max: 23, rain: 0 }, wet, mild, hot, { ...hot, rain: 90 }].map(needsLayer)).toEqual([true, true, true, false, true, true]);
    expect(needsLayer({ min: 26, max: 31, rain: 90 })).toBe(false);
  });
  it("notes what is too warm, what is not for the rain and a summer hat in winter, and keeps nothing out", () => {
    const cases: [Garment, Day, string[]][] = [[g("top", ["white"], { warmth: 5 }), hot, ["warm"]], [g("shoes", ["white"]), wet, ["rain"]], [g("outer", ["white"]), wet, ["rain"]], [g("shoes", ["white"], { rain: true }), wet, []], [g("hat", ["beige"], { warmth: 1 }), cold, ["light"]], [g("shoes", ["white"]), mild, []]];
    for (const [x, day, notes] of cases) { expect(notesOf(x, day)).toEqual(notes); expect(whyNot(x, rules(day))).toEqual([]); }
  });
  it("never asks trousers, a top, a dress, a hat or a bag whether they are for the rain", () => {
    for (const t of ["top", "bottom", "dress", "hat", "bag"] as Type[]) expect(notesOf(g(t, ["white"]), { min: 21, max: 24, rain: 90 }), t).toEqual([]);
  });
  it("says in words what a set lacks for the day, and nothing when it suits it or there is no forecast", () => {
    const base = [g("top", ["white"]), g("bottom", ["denim"])], dry = g("shoes", ["white"]), boots = g("shoes", ["black"], { rain: true }), coat = g("outer", ["black"], { rain: true });
    expect(dayNote([...base, dry], wet)).toBe("צפוי גשם: אין בסט ג'קט, והנעליים לא מסומנות לגשם");
    expect(dayNote([...base, boots, coat], wet)).toBe("");
    expect(dayNote([...base, dry], cold)).toBe("קר היום, ואין בסט ג'קט");
    expect(dayNote([...base, dry], { ...hot, rain: 90 })).toBe("צפוי גשם: הנעליים לא מסומנות לגשם. יש היום הפרש במעלות, ואין בסט ג'קט");
    expect(dayNote([g("top", ["white"], { warmth: 5, name: "סריג" }), g("bottom", ["denim"]), dry], { min: 24, max: 31, rain: 0 })).toBe("חם היום: סריג פחות מתאים");
    expect(dayNote([...base, dry], null)).toBe(""); expect(dayNote([], wet)).toBe("");
    expect(setOk([...base, boots, coat], rules(wet))).toContain("weather");
    expect(setOk([...base, dry, coat], rules(wet))).not.toContain("weather"); // the coat is right, the set is not
  });
  it("is not guessed: with no forecast the weather is not checked, and no tag is given for it", () => {
    const coat = g("outer", ["black"], { warmth: 5 });
    expect(whyNot(coat, rules(null))).toEqual([]);
    expect(match(coat, [], rules(null)).ok).toEqual([]);
  });
});

describe("what was worn", () => {
  it("waits as many days as its type says, and zero means it doesn't matter", () => {
    const top = g("top", ["white"]), shoes = g("shoes", ["white"]);
    expect(whyNot(top, rules(mild, { [top.id]: 6 }))).toEqual(["recent"]);
    expect(whyNot(top, rules(mild, { [top.id]: 7 }))).toEqual([]);
    expect(whyNot(shoes, rules(mild, { [shoes.id]: 0 }))).toEqual([]);
  });
});

describe("finding sets", () => {
  const colors: Color[] = ["white", "black", "red", "green", "blue", "beige", "yellow", "navy"], styles = ["work", "casual", "classic", "evening", "sport"] as const;
  /** A closet that is made up, the same one for the same seed. */
  const some = (seed: number): Garment[] => { let x = seed; const r = (m: number) => { x = (x * 48271) % 2147483647; return x % m; }; return (["top", "top", "top", "top", "bottom", "bottom", "bottom", "dress", "outer", "outer", "shoes", "shoes", "shoes", "hat", "bag"] as Type[]).map((t) => g(t, [colors[r(8)]!], { warmth: 1 + r(5), rain: r(2) === 0, styles: styles.filter(() => r(2) === 0), state: r(6) === 0 ? "wash" : "in" })); };
  it("never gives a set that breaks a rule, whatever is in the closet and whatever the day", () => {
    let seen = 0;
    for (let seed = 1; seed <= 120; seed++) for (const day of [cold, mild, wet, hot, null]) {
      const all = some(seed), r = rules(day, { [all[0]!.id]: 2 });
      for (const s of findSets(all, {}, r).sets) { expect(whySet(s, r)).toEqual([]); seen++; }
    }
    expect(seen).toBeGreaterThan(1000);
  });
  it("hides no set for the weather: each combination is found, with the layer that suits the day or without one", () => {
    const tops = Array.from({ length: 10 }, () => g("top", ["green"])), all = [...tops, g("top", ["white"]), g("bottom", ["black"]), g("shoes", ["black"]), g("outer", ["red"])], found = findSets(all, {}, rules(cold)).sets;
    expect(found).toHaveLength(11); // the red jacket goes only with the white top
    expect(found.filter((s) => s.some((x) => x.type === "outer"))).toHaveLength(1);
    expect(byDay(found, cold).map((l) => l.length)).toEqual([1, 10]);
    for (let seed = 1; seed <= 40; seed++) for (const day of [cold, wet, hot]) {
      const closet = some(seed), base = (s: Garment[]) => s.filter((x) => x.type !== "outer").map((x) => x.id).join(), of = (d: Day | null) => new Set(findSets(closet, {}, rules(d)).sets.map(base));
      expect(of(day)).toEqual(of(null));
    }
  });
  it("puts a set without a layer first when the only layer is wrong for the day", () => {
    const all = [g("top", ["white"]), g("bottom", ["denim"]), g("shoes", ["white"], { rain: true }), g("outer", ["black"], { warmth: 4 })], [best] = byDay(findSets(all, {}, rules({ min: 18, max: 28, rain: 80 })).sets, { min: 18, max: 28, rain: 80 });
    expect(best!.map((s) => s.length)).toEqual([3]);
  });
  it("ends at once when no garment of a set has the colour or style that was asked for", () => {
    const many = Array.from({ length: 120 }, (_, i) => g((["top", "bottom", "shoes"] as Type[])[i % 3]!, ["white"])), t = performance.now();
    expect(findSets([...many, g("hat", ["green"], { styles: ["evening"] })], { color: "green" }, rules(cold)).sets).toEqual([]);
    expect(findSets([...many, g("hat", ["green"], { styles: ["evening"] })], { style: "evening" }, rules(cold)).sets).toEqual([]);
    expect(performance.now() - t).toBeLessThan(200);
  });
  it("gives every set that passes, when there is room", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const all = some(seed), r = rules(mild), of = (t: Type) => all.filter((x) => x.type === t);
      const by = [...of("top").flatMap((a) => of("bottom").flatMap((b) => of("shoes").map((c) => [a, b, c]))), ...of("dress").flatMap((a) => of("shoes").map((c) => [a, c]))].filter((s) => !whySet(s, r).length);
      expect(findSets(all, {}, r).sets).toHaveLength(by.length);
    }
  });
  it("keeps what was asked for in every set, and gives none when that cannot be worn", () => {
    const all = some(7), skirt = g("bottom", ["black"], { styles: [] }), washed = g("top", ["white"], { state: "wash" });
    const sets = findSets([...all, skirt], { keep: [skirt.id] }, rules()).sets;
    expect(sets.length).toBeGreaterThan(0);
    expect(sets.every((s) => s.includes(skirt))).toBe(true);
    expect(findSets([...all, washed], { keep: [washed.id] }, rules()).sets).toEqual([]);
    expect(findSets([...all, skirt], { keep: [skirt.id, all.find((x) => x.type === "dress")!.id] }, rules()).sets).toEqual([]);
  });
  it("stops at a limit in a very large closet, and says so", () => {
    const many = (["top", "bottom", "outer", "shoes"] as Type[]).flatMap((t) => Array.from({ length: 60 }, () => g(t, ["black"], { styles: [] })));
    const t = performance.now(), r = findSets(many, {}, rules(cold));
    expect(r.capped).toBe(true);
    varied(r.sets, 20);
    expect(performance.now() - t).toBeLessThan(3000);
  });
  it("shows a varied part, and goes on from where it stopped", () => {
    const all = (["top", "bottom", "shoes"] as Type[]).flatMap((t) => Array.from({ length: 4 }, () => g(t, ["black"], { styles: [] }))), { sets } = findSets(all, {}, rules());
    const first = varied(sets, 4), next = varied(sets, 4, 4);
    expect(new Set(first.map((s) => s[0])).size).toBe(4);
    expect(new Set(first.map((s) => s[1])).size).toBe(4);
    expect(next.some((s) => first.includes(s))).toBe(false);
  });
});

it("a dress takes the place of a top and a bottom, and they of it", () => {
  expect(put({ top: "a", bottom: "b", shoes: "c" }, "dress", "d")).toEqual({ shoes: "c", dress: "d" });
  expect(put({ dress: "d", shoes: "c" }, "top", "a")).toEqual({ shoes: "c", top: "a" });
  expect(put({ top: "a", hat: "h" }, "hat", null)).toEqual({ top: "a" });
});
