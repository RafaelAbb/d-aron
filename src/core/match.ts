// What goes with what. Every check answers yes or no and has a fixed tag; nothing here ranks. The server uses it
// for agents and the site uses the same file for a swap, so both always say the same.
//
// Between garments two things are checked for now: a shared style, and colours that are related. Dressiness and
// pattern are kept with each garment and wait for a later version (docs/matching.md).
import { families } from "./color.ts";
import { SLOTS, type Day, type Garment, type Gaps, type NamedColor, type Outfit, type Type } from "./words.ts";

export const TAGS = { style: "סגנון", color: "צבע", weather: "מזג אוויר", wash: "בכביסה", recent: "נלבש לאחרונה", missing: "חסר בגד" } as const;
export type Tag = keyof typeof TAGS;
/** `day` is null when there is no forecast: the weather is then not checked at all. `worn`: days since each garment was worn. */
export interface Rules { day: Day | null; gaps: Gaps; worn: Record<string, number> }

const inOrder = (tags: Tag[]): Tag[] => (Object.keys(TAGS) as Tag[]).filter((t) => tags.includes(t));

// ----- weather -----
export const isHot = (d: Day) => d.max > 25;
export const isRainy = (d: Day) => d.rain > 50;
export const needsLayer = (d: Day) => d.min < 10 || d.max - d.min >= 8 || (isRainy(d) && !isHot(d));

// ----- colour -----
/** Where a strong colour stands on the 12-part colour wheel. The same place is one colour in its tones. */
const WHEEL: Partial<Record<NamedColor, number>> = { red: 0, burgundy: 0, pink: 0, orange: 2, yellow: 4, green: 6, turquoise: 7, blue: 8, lightblue: 8, purple: 10 };
/** Neutral colours, by the tones that repeat each other. They go with everything. */
const TONE: Partial<Record<NamedColor, number>> = { cream: 1, beige: 1, brown: 1, gold: 1, navy: 2, denim: 2, black: 3, grey: 3, silver: 3, white: 4 };
/** Up to this many parts apart, two strong colours are neighbours. */
const NEIGHBOURS = 2;
const strong = (g: Garment) => families(g.colors).filter((c) => c in WHEEL);
const apart = (a: NamedColor, b: NamedColor) => { const d = Math.abs(WHEEL[a]! - WHEEL[b]!); return Math.min(d, 12 - d); };
const near = (a: Garment, b: Garment, max: number) => strong(a).some((x) => strong(b).some((y) => apart(x, y) <= max));
const echoes = (a: Garment, b: Garment) => near(a, b, 0) || families(a.colors).some((x) => x in TONE && families(b.colors).some((y) => TONE[x] === TONE[y]));
/** Two garments' colours go together: one of them is neutral, or their strong colours are tones or neighbours. */
export const colorsFit = (a: Garment, b: Garment) => !strong(a).length || !strong(b).length || near(a, b, NEIGHBOURS);

// ----- style -----
const styled = (set: Garment[]) => set.filter((g) => g.styles.length);
const sharedStyles = (set: Garment[]) => styled(set).map((g) => g.styles).reduce((a, b) => a.filter((s) => b.includes(s)));

// ----- one garment, a set, and a garment beside a set -----
/** The tags that keep one garment out of any set today. */
export function whyNot(g: Garment, r: Rules): Tag[] {
  const no: Tag[] = [], d = r.day, worn = r.worn[g.id];
  if (g.state !== "in") no.push("wash");
  if (worn !== undefined && worn < r.gaps[g.type]) no.push("recent");
  if (d) {
    const tooWarm = isHot(d) && (g.warmth > 3 || (g.type === "outer" && !needsLayer(d)));
    const summerHat = g.type === "hat" && g.warmth === 1 && d.max < 20;
    const wet = isRainy(d) && (g.type === "shoes" || g.type === "outer") && !g.rain;
    if (tooWarm || summerHat || wet) no.push("weather");
  }
  return no;
}
/** What the garments say about each other: colour and style. */
function clash(set: Garment[]): Tag[] {
  const no: Tag[] = [];
  if (set.some((a, i) => set.slice(i + 1).some((b) => !colorsFit(a, b)))) no.push("color");
  if (styled(set).length > 1 && !sharedStyles(set).length) no.push("style");
  return no;
}
export const isWhole = (o: Outfit) => !!o.shoes && (o.dress ? !o.top && !o.bottom : !!o.top && !!o.bottom);
/** The tags on which a whole set fails; empty when it fits. */
export function whySet(set: Garment[], r: Rules): Tag[] {
  const no = set.flatMap((g) => whyNot(g, r));
  if (!isWhole(Object.fromEntries(set.map((g) => [g.type, g.id])))) no.push("missing");
  if (r.day && needsLayer(r.day) && !set.some((g) => g.type === "outer")) no.push("weather");
  return inOrder([...no, ...clash(set)]);
}
/** One garment beside the rest of a set. `no`: what it fails on. `ok`: only where there is a reason to say it matches. */
export function match(g: Garment, rest: Garment[], r: Rules): { no: Tag[]; ok: Tag[] } {
  const no = inOrder([...whyNot(g, r), ...clash([g, ...rest])]), ok: Tag[] = [], bold = rest.filter((x) => strong(x).length);
  // A strong colour that is the only one, or near another; a neutral under a strong colour; a neutral that repeats a tone.
  if (rest.length && (strong(g).length ? !bold.length || bold.some((x) => near(g, x, NEIGHBOURS)) : bold.length || rest.some((x) => echoes(g, x)))) ok.push("color");
  if (g.styles.length && styled(rest).length) ok.push("style");
  if (r.day && ((g.type === "outer" && needsLayer(r.day)) || (isHot(r.day) && g.warmth < 3) || (isRainy(r.day) && g.rain && g.type === "shoes"))) ok.push("weather");
  return { no, ok: inOrder(ok.filter((t) => !no.includes(t))) };
}
/** What holds a whole set together: every tag that one of its garments earned and the set does not fail on. */
export function setOk(set: Garment[], r: Rules): Tag[] {
  const no = whySet(set, r);
  return inOrder(set.flatMap((g) => match(g, set.filter((x) => x !== g), r).ok)).filter((t) => !no.includes(t));
}
/** How a set's strong colours relate, as a fact without a score. */
export function colorRelation(set: Garment[]): "neutral" | "one" | "tones" | "neighbours" | "far" {
  const places = [...new Set(set.flatMap(strong))];
  if (!places.length) return "neutral";
  if (places.length === 1) return "one";
  const most = Math.max(...places.flatMap((a) => places.map((b) => apart(a, b))));
  return most === 0 ? "tones" : most <= NEIGHBOURS ? "neighbours" : "far";
}

/** Puts a garment in a set (or, with no garment, takes its type out). A dress and a top with a bottom replace each other. */
export function put(o: Outfit, type: Type, id: string | null): Outfit {
  const s = { ...o };
  if (id) s[type] = id; else delete s[type];
  if (id && type === "dress") { delete s.top; delete s.bottom; }
  if (id && (type === "top" || type === "bottom")) delete s.dress;
  return s;
}
export const garmentsOf = (o: Outfit, by: (id: string) => Garment | undefined): Garment[] => SLOTS.flatMap((s) => { const g = o[s] && by(o[s]); return g ? [g] : []; });

// ----- finding sets -----
export interface Ask {
  /** Garments that must be in every set. */
  keep?: string[];
  /** Only sets in which at least one garment has this style, and no garment has only other styles. */
  style?: Garment["styles"][number];
  /** At least one garment in this colour, or in an exact one that counts as it. */
  color?: NamedColor;
  /** Add one of these to every set too. The layer the weather asks for is always there. */
  add?: ("outer" | "hat" | "bag")[];
  /** Style checks to leave out when too little is left. */
  relax?: ("color" | "style")[];
}
/** The most sets, and the most steps of the search. A search that reaches either says that it may have missed some. */
const MOST = 20_000, STEPS = 300_000;
/** Every set that passes, up to a limit; `capped` says that there may be more. Past the limit the search is made again, with an equal part of it for each garment, so that none is left out for its place in the closet. */
export function findSets(all: Garment[], ask: Ask, r: Rules): { sets: Garment[][]; capped: boolean } { const f = search(all, ask, r, false); return f.capped ? search(all, ask, r, true) : f; }
function search(all: Garment[], ask: Ask, r: Rules, fair: boolean): { sets: Garment[][]; capped: boolean } {
  const keep = new Set(ask.keep ?? []), relax = new Set(ask.relax ?? []), kept = all.filter((g) => keep.has(g.id));
  const fits = all.filter((g) => !whyNot(g, r).length && (!ask.style || !g.styles.length || g.styles.includes(ask.style)));
  // A garment that must be in: nothing else of its type is looked at. One that cannot be worn today gives no set.
  const of = (t: Type) => { const k = kept.filter((g) => g.type === t); return k.length ? (k.length === 1 ? fits.filter((g) => g === k[0]) : []) : fits.filter((g) => g.type === t); };
  const must = (t: Type) => kept.some((g) => g.type === t) || !!ask.add?.includes(t as "outer") || (t === "outer" && !!r.day && needsLayer(r.day));
  const extra = (["outer", "hat", "bag"] as const).filter(must);
  const bases: Type[][] = [["top", "bottom", "shoes", ...extra], ["dress", "shoes", ...extra]].filter((b) => kept.every((g) => (b as Type[]).includes(g.type))) as Type[][];
  const sets: Garment[][] = [], place = new Map(all.map((g, i) => [g, i]));
  let capped = false, step = 0;
  // Nothing in the closet can answer this: no need to look at every set to find that out.
  if ((ask.color && !fits.some((g) => families(g.colors).includes(ask.color!))) || (ask.style && !fits.some((g) => g.styles.includes(ask.style!)))) return { sets, capped };
  const goes = (set: Garment[], g: Garment) => (relax.has("color") || set.every((x) => colorsFit(x, g))) && (relax.has("style") || styled([...set, g]).length < 2 || sharedStyles([...set, g]).length > 0);
  for (const base of bases) {
    const lists = base.map(of), deep = lists.map((_, i) => lists.slice(i + 1).reduce((n, l) => n + l.length, 0));
    if (lists.some((l) => !l.length)) continue;
    const grow = (set: Garment[], i: number, room: number, until: number) => {
      if (sets.length >= room || (step >= until && i < lists.length)) { capped = true; return; }
      if (i === lists.length) { if ((!ask.style || set.some((g) => g.styles.includes(ask.style!))) && (!ask.color || set.some((g) => families(g.colors).includes(ask.color!)))) sets.push(set); return; }
      // Each list starts somewhere else, so that it does not leave out the same garments beside it every time.
      const l = lists[i]!, from = l.length ? set.reduce((n, g) => n + place.get(g)!, 0) % l.length : 0;
      for (let k = 0; k < l.length; k++) { const g = l[(from + k) % l.length]!; step++; if (!goes(set, g)) continue; const more = fair ? l.length - k : 1; grow([...set, g], i + 1, Math.min(room, sets.length + Math.max(1, Math.floor((room - sets.length) / more))), Math.min(until, step + Math.max(deep[i]!, Math.floor((until - step) / more)))); }
    };
    grow([], 0, sets.length + MOST / bases.length, step + STEPS / bases.length);
  }
  return { sets, capped };
}
/** A set drawn by chance out of all that pass, and other clothes than `now` where there are others. `pool`: those it was drawn from. Nobody weighs it. */
export function draw(all: Garment[], r: Rules, now: Outfit = {}, chance: () => number = Math.random): { set: Garment[]; of: number; atLeast: boolean; pool: Garment[][] } | null {
  const { sets, capped } = findSets(all, {}, r), same = (set: Garment[]) => set.every((g) => now[g.type] === g.id), others = sets.filter((s) => !same(s)), from = others.length ? others : sets;
  return from.length ? { set: from[Math.min(from.length - 1, Math.floor(chance() * from.length))]!, of: sets.length, atLeast: capped, pool: from } : null;
}
/** When nothing passes: the checks of which any one alone is what stops it. "missing" when there is no whole set to begin with. */
export function stops(all: Garment[], r: Rules): Tag[] {
  const some = (x: Partial<Rules>, relax: Ask["relax"] = []) => findSets(all, { relax }, { ...r, ...x }).sets.length > 0;
  const free = Object.fromEntries(SLOTS.map((s) => [s, 0])) as Gaps, here = (t: Type) => all.some((g) => g.type === t && g.state === "in");
  if (!here("shoes") || !(here("dress") || (here("top") && here("bottom")))) return ["missing"];
  return inOrder([...(some({}, ["style"]) ? ["style" as const] : []), ...(some({}, ["color"]) ? ["color" as const] : []), ...(r.day && some({ day: null }) ? ["weather" as const] : []), ...(some({ gaps: free }) ? ["recent" as const] : [])]);
}
const LOOKED = 1000;
/** A varied part of the sets: each next one is made of the garments that were shown least. Not an order of quality. */
export function varied(sets: Garment[][], count: number, skip = 0): Garment[][] {
  // Of very many sets, some from everywhere among them are enough to choose from, always the same ones, so that a second page goes on from the first.
  const n = sets.length, used = new Map<string, number>(), left = new Set(n > LOOKED ? Array.from({ length: LOOKED }, (_, i) => sets[Math.floor(((i * 0.6180339887) % 1) * n)]!) : sets), out: Garment[][] = [];
  // Tops, bottoms and dresses make a set look different; the rest breaks ties.
  const weight = (s: Garment[]) => s.reduce((n, g) => n + (used.get(g.id) ?? 0) * (["top", "bottom", "dress"].includes(g.type) ? 10 : 1), 0);
  while (out.length < skip + count && left.size) {
    let best: Garment[] | null = null, least = Infinity;
    for (const s of left) { const w = weight(s); if (w < least) { least = w; best = s; if (!w) break; } }
    left.delete(best!); out.push(best!);
    for (const g of best!) used.set(g.id, (used.get(g.id) ?? 0) + 1);
  }
  return out.slice(skip);
}
