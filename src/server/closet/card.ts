// The picture of a set: the clothes on the rail, what each one is, and the day's weather. The server draws it when it
// is asked for, always in the same way, and keeps nothing of it. No AI takes part in it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { colorName, families, paint } from "../../core/color.ts";
import { garmentsOf, isHot, isRainy, needsLayer } from "../../core/match.ts";
import { BODY, FRAME, ORDER, places, SIDE } from "../../core/place.ts";
import { PATTERNS, SLOTS, STYLES, SUBTYPES, TYPES, type Garment, type Weather } from "../../core/words.ts";
import { Refused } from "../kit/accounts.ts";
import type { Closet, GarmentView } from "./closet.ts";
import { Busy } from "./cutouts.ts";

const PARTS = ["ground", "rail", "hook", "sun", "moon", "maybe", "rain", "logo"] as const;
export type CardArt = Record<(typeof PARTS)[number], Buffer> & { font: string };
/** The parts that the build drew, read once at start. */
export function loadCardArt(dir: string): CardArt {
  const font = join(dir, "Rubik.ttf");
  if (!existsSync(font)) throw new Error(`missing Rubik.ttf in ${dir}: run npm run build`);
  return { ...(Object.fromEntries(PARTS.map((n) => [n, readFileSync(join(dir, `${n}.png`))])) as Record<(typeof PARTS)[number], Buffer>), font };
}
export interface CardAsk { date: string; /** null: there is no forecast now. undefined: not for whoever asks. */ weather?: Weather | null; owner: string; garments: (Garment & { picture: { data: Buffer; width: number; height: number; whole: boolean } | null })[] }

// ----- the day in fixed words -----
const warmth = (max: number) => (max < 14 ? "קר" : max < 20 ? "קריר" : max < 26 ? "נעים" : max < 31 ? "חם" : "חם מאוד");
/** One line about the day, by the same limits as the matching. */
export function dayInWords(w: Weather): string {
  return inWords(w).filter(Boolean).join(". ");
}
/** What the day is, and what it asks for. */
function inWords(w: Weather): [string, string] {
  const wet = isRainy(w) ? ` וגשום, ${w.rain}%` : w.rain > 20 ? `, אולי גשם, ${w.rain}%` : "";
  const layer = !needsLayer(w) ? "" : w.min < 10 || (isRainy(w) && !isHot(w)) ? "כדאי שכבה עליונה" : "כדאי שכבה שאפשר להוריד";
  return [`${warmth(w.max)}${wet}`, [isHot(w) ? "עדיף בלי בגדים חמים" : "", layer].filter(Boolean).join(", ")];
}
/** The hours that stand for the morning, the middle of the day and the evening. */
const parts = (w: Weather) => ([["בוקר", 8], ["צהריים", 13], ["ערב", 20]] as const).map(([name, at]) => { const h = w.hours.reduce((a, b) => (Math.abs(b.hour - at) < Math.abs(a.hour - at) ? b : a)); return { name, temp: h.temp, sign: h.rain > 50 ? ("rain" as const) : h.rain > 20 || (h.cloud ?? 0) > 60 ? ("maybe" as const) : at < 18 ? ("sun" as const) : ("moon" as const) }; });
/** What a garment is, without what its name already says. */
export function detail(g: Garment): string {
  const said = [(g.subtype && SUBTYPES[g.type][g.subtype]) || TYPES[g.type], families(g.colors).map((c) => colorName(c)).join(" ו"), g.pattern === "plain" ? "" : PATTERNS[g.pattern], g.styles.map((s) => STYLES[s]).join(", ")];
  return said.filter((x) => x && !g.name.includes(x)).join(" · ");
}

// ----- drawing -----
const W = 1080, EDGE = 48, INK = "#151c3a", MUTE = "#475070", SCALE = 780 / FRAME.width, LEFT = (W - 780) / 2, TOP = 392, ROW = 88;
interface Mark { data: Buffer; width: number; height: number }
const raw = (m: Mark): OverlayOptions["input"] => m.data;
const at = (m: Mark, left: number, top: number): OverlayOptions => ({ input: raw(m), raw: { width: m.width, height: m.height, channels: 4 }, left: Math.round(left), top: Math.round(top) });
/** Text as people wrote it, ready for the drawing library: its own signs are not markup, and what the typeface does not have is left out. */
const plain = (s: string) => s.replace(/\p{Extended_Pictographic}|[\u200d\ufe0f\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}]/gu, "").replace(/\s+/g, " ").trim();
const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** One line of text. All lines of one size have one height, so they stand on one line; what is too wide ends with three dots. */
async function line(art: CardArt, text: string, o: { size: number; weight?: number; color?: string; max?: number }): Promise<Mark> {
  let s = plain(text);
  for (;;) {
    // The bar is drawn with no colour: it is the highest and the lowest sign, and gives every line the same height.
    const { data, info } = await sharp({ text: { text: `<span alpha="1">|</span><span weight="${o.weight ?? 400}" foreground="${o.color ?? INK}">${safe(s) || " "}</span>`, fontfile: art.font, font: `Rubik ${o.size}`, dpi: 72, rgba: true, wrap: "none" } }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let l = info.width, r = -1;
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3]! > 8) { if (x < l) l = x; if (x > r) r = x; }
    const width = Math.max(1, r - l + 1);
    if (o.max && width > o.max && s.length > 2) { s = `${[...s.replace(/…$/, "")].slice(0, Math.min([...s].length - 2, Math.floor([...s].length * (o.max / width)))).join("").trimEnd()}…`; continue; }
    const cut = Buffer.alloc(width * info.height * 4);
    if (r >= 0) for (let y = 0; y < info.height; y++) data.copy(cut, y * width * 4, (y * info.width + l) * 4, (y * info.width + l + width) * 4);
    return { data: cut, width, height: info.height };
  }
}
/** A shape with round corners. `colors`: from top to bottom, in equal parts. */
function block(width: number, height: number, r: number, colors: string[], alpha = 1): Mark {
  const data = Buffer.alloc(width * height * 4), rgb = colors.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = Math.max(r - x - 0.5, x + 0.5 - (width - r), 0), dy = Math.max(r - y - 0.5, y + 0.5 - (height - r), 0), c = rgb[Math.floor((y / height) * rgb.length)]!, i = (y * width + x) * 4;
    data[i] = c[0]!; data[i + 1] = c[1]!; data[i + 2] = c[2]!; data[i + 3] = Math.round(255 * alpha * Math.max(0, Math.min(1, r - Math.hypot(dx, dy) + 0.5)));
  }
  return { data, width, height };
}
const rounded = async (input: Buffer, width: number, height: number, r: number): Promise<Mark> => { const m = block(width, height, r, ["#ffffff"]); return { data: await sharp(input).resize(width, height, { fit: "cover" }).ensureAlpha().composite([{ input: m.data, raw: { width, height, channels: 4 }, blend: "dest-in" }]).raw().toBuffer(), width, height }; };
/** A garment and the soft shadow under it. */
async function hung(p: { data: Buffer; whole: boolean }, w: number, h: number): Promise<{ it: Mark; shade: Mark; pad: number }> {
  const it = p.whole ? await rounded(p.data, w, h, 22) : { data: await sharp(p.data).resize(w, h, { fit: "fill" }).ensureAlpha().raw().toBuffer(), width: w, height: h }, pad = 30, sw = w + 2 * pad, sh = h + 2 * pad, dark = Buffer.alloc(sw * sh * 4);
  for (let i = 0; i < sw * sh; i++) { dark[i * 4] = 0x2a; dark[i * 4 + 1] = 0x3a; dark[i * 4 + 2] = 0x70; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dark[((y + pad) * sw + x + pad) * 4 + 3] = it.data[(y * w + x) * 4 + 3]! * 0.3;
  return { it, shade: { data: await sharp(dark, { raw: { width: sw, height: sh, channels: 4 } }).blur(10).raw().toBuffer(), width: sw, height: sh }, pad };
}

/** Who a picture is drawn for. `still` refuses when they left, or may not get pictures any more. */
export interface Asker { person: string; still(): void }
/** Drawn one at a time, on the whole server: a picture takes memory while it is made. Nobody holds the line alone. */
const LINE = 12, EACH = 3, inLine: string[] = [];
let drawing: Promise<unknown> = Promise.resolve();
export function oneByOne<T>(by: Asker, fn: () => Promise<T>): Promise<T> {
  if (inLine.length >= LINE || inLine.filter((x) => x === by.person).length >= EACH) return Promise.reject(new Busy("יש עכשיו הרבה תמונות בתור. נסו שוב בעוד רגע", 503, 5));
  inLine.push(by.person);
  // Asked again when their turn comes, and again before the picture leaves.
  const r = drawing.then(async () => { by.still(); const out = await fn(); by.still(); return out; }).finally(() => { inLine.splice(inLine.indexOf(by.person), 1); });
  drawing = r.catch(() => undefined);
  return r;
}

export async function drawCard(art: CardArt, ask: CardAsk): Promise<Buffer> {
  const set = SLOTS.flatMap((t) => ask.garments.filter((g) => g.type === t)), rows = Math.ceil(set.length / 2), low = TOP + Math.round(FRAME.height * SCALE) + 28, high = 36 + rows * ROW, H = low + high + EDGE;
  const on: OverlayOptions[] = [], put = (m: Mark, x: number, y: number) => { on.push(at(m, x, y)); }, right = (m: Mark, edge: number, y: number) => put(m, edge - m.width, y), middle = (m: Mark, x: number, y: number) => put(m, x - m.width / 2, y);
  const say = (text: string, size: number, o: { weight?: number; color?: string; max?: number } = {}) => line(art, text, { size, ...o });

  // The site's name and the day.
  put(await rounded(art.logo, 84, 84, 24), W - EDGE - 84, 44);
  right(await say("D-Aron", 50, { weight: 600 }), W - EDGE - 104, 56);
  put(await say(new Date(`${ask.date}T12:00:00Z`).toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }), 34, { weight: 500, color: MUTE }), EDGE, 66);

  // The weather.
  put(block(W - 2 * EDGE, 196, 44, ["#ffffff"], 0.62), EDGE, 150);
  const w = ask.weather, edge = W - EDGE - 40;
  if (w) {
    right(await say(`\u200e${w.min}°–${w.max}°\u200e`, 60, { weight: 600 }), edge, 160);
    const range = 300;
    right(await say(w.city, 32, { weight: 500, color: MUTE, max: 200 }), edge - range + 40, 186);
    const [is, asks] = inWords(w);
    right(await say(is, 30, { weight: 600, max: 540 }), edge, asks ? 240 : 256); if (asks) right(await say(asks, 28, { color: MUTE, max: 540 }), edge, 284);
    // From left to right, as time goes on every chart of the site.
    for (const [i, p] of parts(w).entries()) { const x = EDGE + 90 + i * 128; middle(await say(p.name, 25, { color: MUTE }), x, 172); on.push({ input: art[p.sign], left: x - 32, top: 210 }); middle(await say(`\u200e${p.temp}°`, 34, { weight: 600 }), x, 280); }
  } else {
    right(await say(w === null ? "אין תחזית כרגע" : `הארון של ${ask.owner}`, 42, { weight: 600, max: W - 2 * EDGE - 80 }), edge, 188);
    right(await say(w === null ? "מזג האוויר לא נבדק" : "הסט שנבחר", 30, { weight: 500, color: MUTE }), edge, 262);
  }

  // The clothes on the rail, in the middle also when there is no jacket beside them.
  on.push({ input: art.rail, left: 0, top: TOP - 14 });
  const spots = places(Object.fromEntries(set.map((g) => [g.type, { subtype: g.subtype, shape: g.picture ? g.picture.width / g.picture.height : 0.8 }]))), boxes = Object.values(spots), shift = boxes.length ? W / 2 - ((Math.min(...boxes.map((r) => r[0])) + Math.max(...boxes.map((r) => r[0] + r[2]))) / 2) * SCALE : LEFT, hook = (x: number) => on.push({ input: art.hook, left: Math.round(shift + (x - 25) * SCALE), top: Math.round(TOP - 10 * SCALE) });
  if (spots.top || spots.bottom || spots.dress) hook(BODY);
  if (spots.outer) hook(SIDE);
  const bare: [number, number, number, number][] = [];
  for (const t of ORDER) {
    const g = set.find((x) => x.type === t), r = spots[t];
    if (!g || !r) continue;
    const x = Math.round(shift + r[0] * SCALE), y = Math.round(TOP + r[1] * SCALE), gw = Math.max(8, Math.round(r[2] * SCALE)), gh = Math.max(8, Math.round(r[3] * SCALE));
    if (!g.picture) { put(block(gw, gh, 24, ["#ffffff"], 0.6), x, y); if (!bare.some(([a, b, c, d]) => x < a + c && a < x + gw && y < b + d && b < y + gh)) middle(await say("אין תמונה", 26, { color: MUTE, max: gw - 12 }), x + gw / 2, y + gh / 2 - 16); bare.push([x, y, gw, gh]); continue; }
    const h = await hung(g.picture, gw, gh);
    put(h.shade, x - h.pad, y - h.pad + 12); put(h.it, x, y);
  }

  // What each one is: two in a row, from the right.
  if (set.length) {
    put(block(W - 2 * EDGE, high, 44, ["#ffffff"], 0.62), EDGE, low);
    const room = (W - 2 * EDGE - 120) / 2;
    for (const [i, g] of set.entries()) {
      const x = i % 2 ? EDGE + 40 + room : W - EDGE - 40, y = low + 18 + Math.floor(i / 2) * ROW, more = detail(g);
      right(block(16, 62, 8, [INK], 0.22), x + 1, y + 13); right(block(14, 60, 7, g.colors.map(paint)), x, y + 14);
      right(await say(`\u200f${plain(g.name) || TYPES[g.type]}`, 31, { weight: 600, max: room - 34 }), x - 34, y + (more ? 6 : 22));
      if (more) right(await say(more, 25, { color: MUTE, max: room - 34 }), x - 34, y + 48);
    }
  }
  return sharp(art.ground).resize(W, H, { fit: "fill" }).composite(on).flatten({ background: "#dfe6f5" }).jpeg({ quality: 88, chromaSubsampling: "4:4:4" }).toBuffer();
}

/** The picture of what a person has chosen now. `weather` is asked for only when it may be shown. */
export async function choiceCard(art: CardArt, closet: Closet, by: Asker, o: { person: string; owner: string; date: string; weather?: () => Promise<Weather | null> }): Promise<{ jpeg: Buffer; garments: GarmentView[]; weather?: Weather | null }> {
  const chosen = () => { const all = closet.garments(); return garmentsOf(closet.store.choice(o.person), (id) => all.find((g) => g.id === id)) as GarmentView[]; };
  if (!chosen().length) throw new Refused("עוד לא נבחר סט להיום", 409);
  const weather = o.weather && await o.weather();
  by.still(); // the forecast can take a few seconds, and the set can be another one by now
  const garments = chosen();
  if (!garments.length) throw new Refused("עוד לא נבחר סט להיום", 409);
  const jpeg = await oneByOne(by, () => drawCard(art, { date: o.date, weather, owner: o.owner, garments: garments.map((g) => ({ ...g, picture: g.photo && { data: closet.photo(g.photo.file), width: g.photo.width, height: g.photo.height, whole: g.photo.kind === "original" } })) }));
  return { jpeg, garments, weather };
}
