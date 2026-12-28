// What an agent gets when it asks what goes together: sets that pass every check, with fixed tags and plain facts.
// It never says which is better.
import { colorRelation, findSets, garmentsOf, isWhole, match, setOk, varied, whySet, type Ask, type Tag } from "../../core/match.ts";
import { SLOTS, type Day, type Garment, type Outfit } from "../../core/words.ts";
import { inWords, type Closet, type GarmentView } from "./closet.ts";

const outfitOf = (set: Garment[]): Outfit => Object.fromEntries(SLOTS.flatMap((s) => { const g = set.find((x) => x.type === s); return g ? [[s, g.id]] : []; }));

export function matchSets(closet: Closet, day: Day | null, ask: Ask, page: { size: number; skip: number }) {
  const all = closet.garments().filter((g) => g.state !== "waiting"), rules = closet.rules(day), found = findSets(all, ask, rules);
  const shown = varied(found.sets, page.size, page.skip) as GarmentView[][], used = new Set(shown.flat().map((g) => g.id));
  const sets = shown.map((set) => ({ outfit: outfitOf(set), matches: setOk(set, rules), colors: colorRelation(set) }));
  const out = { sets, garments: all.filter((g) => used.has(g.id)).map(inWords), found: found.sets.length, atLeast: found.capped, more: Math.max(0, found.sets.length - page.skip - sets.length) };
  if (found.sets.length > 3) return out;
  // Too little to choose from: which check, left out, would give more. The weather is counted only to explain: it cannot be left out.
  const without = (relax: Ask["relax"], gaps = rules.gaps, on = day) => findSets(all, { ...ask, relax: [...(ask.relax ?? []), ...relax!] }, { ...rules, gaps, day: on }).sets.length;
  const free = Object.fromEntries(SLOTS.map((s) => [s, 0])) as typeof rules.gaps;
  return { ...out, few: { ifLeftOut: { color: without(["color"]), style: without(["style"]), recent: without([], free), ...(day ? { weather: without([], rules.gaps, null) } : {}) }, inTheClosetNow: Object.fromEntries(SLOTS.map((s) => [s, all.filter((g) => g.type === s && g.state === "in").length])) } };
}
/** How a choice stands today: what it fails on, and what holds it together. */
export function checkOutfit(closet: Closet, day: Day | null, o: Outfit, /** It was worn today, so "worn recently" says nothing. */ worn = false): { fits: boolean; fails: Tag[]; matches: Tag[]; failing: { id: string; fails: Tag[] }[] } {
  const all = closet.garments(), set = garmentsOf(o, (id) => all.find((g) => g.id === id)), base = closet.rules(day), rules = worn ? { ...base, worn: {} } : base, fails = isWhole(o) || set.length ? whySet(set, rules) : [];
  return { fits: set.length > 0 && !fails.length, fails, matches: setOk(set, rules), failing: set.map((g) => ({ id: g.id, fails: match(g, set.filter((x) => x !== g), rules).no })).filter((x) => x.fails.length) };
}
