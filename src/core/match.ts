// What goes with what. Every check answers yes or no and has a fixed tag; nothing here ranks. The server uses it
// for agents and the site uses the same file for a swap, so both always say the same.
//
// Between garments two things are checked for now: a shared style, and colours that are related. Dressiness and
// pattern are kept with each garment and wait for a later version (docs/matching.md).
import { families } from "./color.ts";
import { SLOTS, type Day, type Garment, type Gaps, type NamedColor, type Outfit, type Type } from "./words.ts";

export const TAGS = { style: "סגנון", color: "צבע", weather: "מזג אוויר", wash: "בכביסה", recent: "נלבש לאחרונה", missing: "חסר בגד" } as const;
export type Tag = keyof typeof TAGS;
/** `day` is null when there is no forecast: the weather is then not looked at. `worn`: days since each garment was worn. */
export interface Rules { day: Day | null; gaps: Gaps; worn: Record<string, number> }

const inOrder = (tags: Tag[]): Tag[] => (Object.keys(TAGS) as Tag[]).filter((t) => tags.includes(t));

// ----- weather -----
export const isHot = (d: Day) => d.max > 25;
export const isRainy = (d: Day) => d.rain > 50;
/** What the weather says about one garment. It never keeps a garment out: it is told, and what suits the day comes first. */
export const NOTES = { rain: "לא לגשם", warm: "חם מדי להיום", light: "לימים חמים" } as const;
export type Note = keyof typeof NOTES;
export function notesOf(g: Garment, d: Day | null): Note[] {
  if (!d) return [];
  const no: Note[] = [];
  if (isRainy(d) && (g.type === "shoes" || g.type === "outer") && !g.rain) no.push("rain");
  if (isHot(d) && (g.warmth > 3 || (g.type === "outer" && !needsLayer(d)))) no.push("warm");
  if (g.type === "hat" && g.warmth === 1 && d.max < 20) no.push("light");
  return no;
}
export const needsLayer = (d: Day) => d.min < 10 || d.max - d.min >= 8 || (isRainy(d) && !isHot(d));
/** What in a set does not suit the day: `bare` when a layer is needed and there is none, and the garments with their notes. */
export function against(set: Garment[], d: Day | null): { bare: boolean; garments: { g: Garment; notes: Note[] }[]; count: number } {
  const bare = !!d && set.length > 0 && needsLayer(d) && !set.some((g) => g.type === "outer"), garments = set.map((g) => ({ g, notes: notesOf(g, d) })).filter((x) => x.notes.length);
  return { bare, garments, count: garments.reduce((n, x) => n + x.notes.length, 0) + Number(bare) };
}
/** The same in a sentence or two. Empty when the set suits the day, or when there is no forecast. */
export function dayNote(set: Garment[], d: Day | null): string {
  if (!d) return "";
  const { bare, garments } = against(set, d), noted = (n: Note) => garments.filter((x) => x.notes.includes(n)).map((x) => x.g), wet = noted("rain").map((g) => g.type), warm = noted("warm"), out: string[] = [], forRain = isRainy(d) && !isHot(d);
  const rain = [bare && forRain ? "אין בסט ג'קט" : "", wet.includes("outer") ? "הג'קט לא מסומן לגשם" : "", wet.includes("shoes") ? "הנעליים לא מסומנות לגשם" : ""].filter(Boolean);
  if (rain.length) out.push(`צפוי גשם: ${rain.join(", ו")}`);
  if (bare && !forRain) out.push(d.min < 10 ? "קר היום, ואין בסט ג'קט" : "יש היום הפרש במעלות, ואין בסט ג'קט");
  if (warm.length) out.push(`חם היום: ${warm.map((g) => g.name).join(", ")} ${warm.length > 1 ? "חמים מדי" : "פחות מתאים"}`);
  if (noted("light").length) out.push("הכובע הוא לימים חמים");
  return out.join(". ");
}

// ----- colour -----
/** Where a strong colour stands on the 12-part colour wheel. The same place is one colour in its tones. */
const WHEEL: Partial<Record<NamedColor, number>> = { red: 0, burgundy: 0, pink: 0, orange: 2, yellow: 4, green: 6, turquoise: 7, blue: 8, lightblue: 8, purple: 10 };
/** Neutral colours, by the tones that repeat each other. They go with everything. */
const TONE: Partial<Record<NamedColor, number>> = { cream: 1, beige: 1, brown: 1, gold: 1, navy: 2, denim: 2, black: 3, grey: 3, silver: 3, white: 4 };
/** Up to this many parts apart, two strong colours are neighbours. */
const NEIGHBOURS = 2;
const strong = (g: Garment) => families(g.colors).filter((c) => c in WHEEL);
const apart = (a: NamedColor, b: NamedColor) => { const d = Math.abs(WHEEL[a]! - WHEEL[b]!); return Math.min(d, 12 - d); };
const within = (a: NamedColor[], b: NamedColor[], max: number) => a.some((x) => b.some((y) => apart(x, y) <= max));
const near = (a: Garment, b: Garment, max: number) => within(strong(a), strong(b), max);
const echoes = (a: Garment, b: Garment) => near(a, b, 0) || families(a.colors).some((x) => x in TONE && families(b.colors).some((y) => TONE[x] === TONE[y]));
const together = (a: NamedColor[], b: NamedColor[]) => !a.length || !b.length || within(a, b, NEIGHBOURS);
/** Two garments' colours go together: one of them is neutral, or their strong colours are tones or neighbours. */
export const colorsFit = (a: Garment, b: Garment) => together(strong(a), strong(b));

// ----- style -----
const styled = (set: Garment[]) => set.filter((g) => g.styles.length);
const sharedStyles = (set: Garment[]) => styled(set).map((g) => g.styles).reduce((a, b) => a.filter((s) => b.includes(s)));

// ----- one garment, a set, and a garment beside a set -----
/** The tags that keep one garment out of any set today. The weather is not one of them. */
export function whyNot(g: Garment, r: Rules): Tag[] {
  const no: Tag[] = [], worn = r.worn[g.id];
  if (g.state !== "in") no.push("wash");
  if (worn !== undefined && worn < r.gaps[g.type]) no.push("recent");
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
  return inOrder([...no, ...clash(set)]);
}
/** One garment beside the rest of a set. `no`: what it fails on. `ok`: only where there is a reason to say it matches. */
export function match(g: Garment, rest: Garment[], r: Rules): { no: Tag[]; ok: Tag[]; notes: Note[] } {
  const no = inOrder([...whyNot(g, r), ...clash([g, ...rest])]), ok: Tag[] = [], bold = rest.filter((x) => strong(x).length);
  // A strong colour that is the only one, or near another; a neutral under a strong colour; a neutral that repeats a tone.
  if (rest.length && (strong(g).length ? !bold.length || bold.some((x) => near(g, x, NEIGHBOURS)) : bold.length || rest.some((x) => echoes(g, x)))) ok.push("color");
  if (g.styles.length && styled(rest).length) ok.push("style");
  const notes = notesOf(g, r.day);
  if (r.day && !notes.length && ((g.type === "outer" && needsLayer(r.day)) || (isHot(r.day) && g.warmth < 3) || (isRainy(r.day) && g.rain && g.type === "shoes"))) ok.push("weather");
  return { no, ok: inOrder(ok.filter((t) => !no.includes(t))), notes };
}
/** What holds a whole set together: every tag that one of its garments earned and the set does not fail on. */
export function setOk(set: Garment[], r: Rules): Tag[] {
  const no = whySet(set, r), dry = !against(set, r.day).count;
  return inOrder(set.flatMap((g) => match(g, set.filter((x) => x !== g), r).ok)).filter((t) => !no.includes(t) && (t !== "weather" || dry));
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
  /** Add one of these to every set too. */
  add?: ("outer" | "hat" | "bag")[];
  /** Style checks to leave out when too little is left. */
  relax?: ("color" | "style")[];
}
/** The most sets, and the most steps of the search. A search that reaches either says that it may have missed some. */
const MOST = 20_000, STEPS = 300_000;
/** The steps of a search that only explains why there are few sets. In a very large closet its counts are then "at least". */
export const EXPLAIN = 50_000;
/** Every set that passes, up to a limit; `capped` says that there may be more. On a day that asks for a layer, the sets with one are there too, and a set without it only where no layer goes with it as well for the day. */
export function findSets(all: Garment[], ask: Ask, r: Rules, steps = STEPS): { sets: Garment[][]; capped: boolean } {
  const plain = whole(all, ask, r, steps);
  if (!r.day || !needsLayer(r.day) || ask.add?.includes("outer") || all.some((g) => g.type === "outer" && ask.keep?.includes(g.id))) return plain;
  const layered = whole(all, { ...ask, add: [...(ask.add ?? []), "outer"] }, r, steps);
  if (!layered.sets.length) return { sets: plain.sets, capped: plain.capped || layered.capped };
  // For each set without its layer: how well the best layer makes it suit the day.
  const under = (set: Garment[]) => set.filter((g) => g.type !== "outer").map((g) => g.id).join(), best = new Map<string, number>();
  for (const s of layered.sets) { const k = under(s), n = against(s, r.day).count; if (n < (best.get(k) ?? Infinity)) best.set(k, n); }
  return { sets: [...layered.sets, ...plain.sets.filter((s) => against(s, r.day).count < (best.get(under(s)) ?? Infinity))], capped: plain.capped || layered.capped };
}
/** One search. Past the limit it is made again, with an equal part of it for each garment, so that none is left out for its place in the closet. */
function whole(all: Garment[], ask: Ask, r: Rules, steps: number) { const f = search(all, ask, r, false, steps); return f.capped ? search(all, ask, r, true, steps) : f; }
function search(all: Garment[], ask: Ask, r: Rules, fair: boolean, steps: number): { sets: Garment[][]; capped: boolean } {
  const keep = new Set(ask.keep ?? []), relax = new Set(ask.relax ?? []), kept = all.filter((g) => keep.has(g.id));
  const fits = all.filter((g) => !whyNot(g, r).length && (!ask.style || !g.styles.length || g.styles.includes(ask.style)));
  // A garment that must be in: nothing else of its type is looked at. One that cannot be worn today gives no set.
  const of = (t: Type) => { const k = kept.filter((g) => g.type === t); return k.length ? (k.length === 1 ? fits.filter((g) => g === k[0]) : []) : fits.filter((g) => g.type === t); };
  const must = (t: Type) => kept.some((g) => g.type === t) || !!ask.add?.includes(t as "outer");
  const extra = (["outer", "hat", "bag"] as const).filter(must);
  const bases: Type[][] = [["top", "bottom", "shoes", ...extra], ["dress", "shoes", ...extra]].filter((b) => kept.every((g) => (b as Type[]).includes(g.type))) as Type[][];
  const sets: Garment[][] = [], place = new Map(all.map((g, i) => [g, i]));
  let capped = false, step = 0;
  const bold = new Map(fits.map((g) => [g, strong(g)])), hasColor = (g: Garment) => families(g.colors).includes(ask.color!), hasStyle = (g: Garment) => g.styles.includes(ask.style!);
  const goes = (set: Garment[], g: Garment) => (relax.has("color") || set.every((x) => together(bold.get(x)!, bold.get(g)!))) && (relax.has("style") || styled([...set, g]).length < 2 || sharedStyles([...set, g]).length > 0);
  for (const base of bases) {
    const lists = base.map(of), deep = lists.map((_, i) => lists.slice(i + 1).reduce((n, l) => n + l.length, 0));
    // A colour or a style that none of these has would only be missed at the end of every set.
    if (lists.some((l) => !l.length) || (ask.color && !lists.flat().some(hasColor)) || (ask.style && !lists.flat().some(hasStyle))) continue;
    const grow = (set: Garment[], i: number, room: number, until: number) => {
      if (sets.length >= room || (step >= until && i < lists.length)) { capped = true; return; }
      if (i === lists.length) { if ((!ask.style || set.some(hasStyle)) && (!ask.color || set.some(hasColor))) sets.push(set); return; }
      // Each list starts somewhere else, so that it does not leave out the same garments beside it every time.
      const l = lists[i]!, from = l.length ? set.reduce((n, g) => n + place.get(g)!, 0) % l.length : 0;
      for (let k = 0; k < l.length; k++) { const g = l[(from + k) % l.length]!; step++; if (!goes(set, g)) continue; const more = fair ? l.length - k : 1; grow([...set, g], i + 1, Math.min(room, sets.length + Math.max(1, Math.floor((room - sets.length) / more))), Math.min(until, step + Math.max(deep[i]!, Math.floor((until - step) / more)))); }
    };
    grow([], 0, sets.length + MOST / bases.length, step + steps / bases.length);
  }
  return { sets, capped };
}
/** Sets in groups by how much in them does not suit the day, those that suit it best first. */
export function byDay(sets: Garment[][], d: Day | null): Garment[][][] {
  const groups: Garment[][][] = [];
  for (const s of sets) (groups[against(s, d).count] ??= []).push(s);
  return groups.filter(Boolean);
}
/** A set drawn by chance out of those that suit the day best, and other clothes than `now` where there are others: from the next best when only the one that is on now is left. `best`: from the best. `only`: nothing else passes. `pool`: those it was drawn from. Nobody weighs it. */
export function draw(all: Garment[], r: Rules, now: Outfit = {}, chance: () => number = Math.random): { set: Garment[]; of: number; atLeast: boolean; best: boolean; only: boolean; pool: Garment[][] } | null {
  const { sets, capped } = findSets(all, {}, r), groups = byDay(sets, r.day), other = (set: Garment[]) => set.some((g) => now[g.type] !== g.id);
  const from = groups.find((group) => group.some(other)) ?? groups[0];
  if (!from) return null;
  const others = from.filter(other), pool = others.length ? others : from;
  return { set: pool[Math.min(pool.length - 1, Math.floor(chance() * pool.length))]!, of: from.length, atLeast: capped, best: from === groups[0], only: sets.length === 1, pool };
}
/** When nothing passes: the checks of which any one alone is what stops it. "missing" when there is no whole set to begin with. */
export function stops(all: Garment[], r: Rules): Tag[] {
  const some = (x: Partial<Rules>, relax: Ask["relax"] = []) => findSets(all, { relax }, { ...r, ...x }, EXPLAIN).sets.length > 0;
  const free = Object.fromEntries(SLOTS.map((s) => [s, 0])) as Gaps, here = (t: Type) => all.some((g) => g.type === t && g.state === "in");
  if (!here("shoes") || !(here("dress") || (here("top") && here("bottom")))) return ["missing"];
  return inOrder([...(some({}, ["style"]) ? ["style" as const] : []), ...(some({}, ["color"]) ? ["color" as const] : []), ...(some({ gaps: free }) ? ["recent" as const] : [])]);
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
