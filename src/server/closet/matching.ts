// What an agent gets when it asks what goes together: sets that pass every check, with fixed tags and plain facts.
// It never says which is better.
import { against, byDay, colorRelation, EXPLAIN, findSets, garmentsOf, isWhole, match, setOk, varied, whySet, type Ask, type Note, type Tag } from "../../core/match.ts";
import { SLOTS, type Day, type Garment, type Outfit } from "../../core/words.ts";
import { inWords, type Closet, type GarmentView } from "./closet.ts";

const outfitOf = (set: Garment[]): Outfit => Object.fromEntries(SLOTS.flatMap((s) => { const g = set.find((x) => x.type === s); return g ? [[s, g.id]] : []; }));

const SAID: Record<Note, string> = { rain: "not marked as good in rain", warm: "too warm for today", light: "for hot days" };
/** What in a set does not suit the day. Told, and never a reason to refuse it. Nothing without a forecast. */
export function dayFacts(set: Garment[], day: Day | null) {
  if (!day || !set.length) return {};
  const { bare, garments, count } = against(set, day);
  return { suitsTheDay: !count, ...(bare ? { noLayer: "a layer would help today, and there is none in the set" } : {}), ...(garments.length ? { notForToday: garments.map(({ g, notes }) => ({ id: g.id, why: notes.map((n) => SAID[n]) })) } : {}) };
}

export function matchSets(closet: Closet, day: Day | null, ask: Ask, page: { size: number; skip: number }) {
  const all = closet.garments().filter((g) => g.state !== "waiting"), rules = closet.rules(day), found = findSets(all, ask, rules), until = page.skip + page.size, first: Garment[][] = [];
  // Those that suit the day best come first, a varied part of each group.
  for (const group of byDay(found.sets, day)) if (first.length < until) first.push(...varied(group, until - first.length));
  const shown = first.slice(page.skip) as GarmentView[][], used = new Set(shown.flat().map((g) => g.id));
  const sets = shown.map((set) => ({ outfit: outfitOf(set), matches: setOk(set, rules), colors: colorRelation(set), ...dayFacts(set, day) }));
  const out = { sets, garments: all.filter((g) => used.has(g.id)).map(inWords), found: found.sets.length, atLeast: found.capped, more: Math.max(0, found.sets.length - page.skip - sets.length) };
  if (found.sets.length > 3) return out;
  // Too little to choose from: which check, left out, would give more.
  const without = (relax: Ask["relax"], gaps = rules.gaps) => findSets(all, { ...ask, relax: [...(ask.relax ?? []), ...relax!] }, { ...rules, gaps }, EXPLAIN).sets.length;
  const free = Object.fromEntries(SLOTS.map((s) => [s, 0])) as typeof rules.gaps;
  return { ...out, few: { ifLeftOut: { color: without(["color"]), style: without(["style"]), recent: without([], free) }, inTheClosetNow: Object.fromEntries(SLOTS.map((s) => [s, all.filter((g) => g.type === s && g.state === "in").length])) } };
}
/** How a choice stands today: what it fails on, and what holds it together. */
export function checkOutfit(closet: Closet, day: Day | null, o: Outfit, /** It was worn today, so "worn recently" says nothing. */ worn = false): { fits: boolean; fails: Tag[]; matches: Tag[]; failing: { id: string; fails: Tag[] }[] } & ReturnType<typeof dayFacts> {
  const all = closet.garments(), set = garmentsOf(o, (id) => all.find((g) => g.id === id)), base = closet.rules(day), rules = worn ? { ...base, worn: {} } : base, fails = isWhole(o) || set.length ? whySet(set, rules) : [];
  return { fits: set.length > 0 && !fails.length, fails, matches: setOk(set, rules), failing: set.map((g) => ({ id: g.id, fails: match(g, set.filter((x) => x !== g), rules).no })).filter((x) => x.fails.length), ...dayFacts(set, day) };
}
