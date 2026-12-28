// Colours: the ones with a name, and any exact one ("#3a7d44"). An exact colour counts as the named colour it is
// closest to, so filters and matching go on working with names, and only the drawing uses the exact one.
import { COLOR_KEYS, COLORS, SUBTYPES, TYPES, type Color, type NamedColor, type Type } from "./words.ts";

/** One named colour has many shades. Each line adds the ones that people still call by its name. */
const SHADES: Record<NamedColor, string> = {
  black: "#000000 #1a1a1a", white: "#ffffff #f0f0f0 #fafaf5", grey: "#4a4a4a #6e6e6e #808080 #a0a0a0 #708090", navy: "#000080 #14213d #1b2a49 #191970", beige: "#d2b48c #c8ad7f #d9c3a5 #bfa58a #b5a48b", brown: "#5c3a21 #3e2716 #a0522d #7b4b2a #a87850 #6b4f3a",
  cream: "#fffdd0 #f5e6c8 #faf0dc #ede0c8", denim: "#5b7fa6 #6f8fb0 #3b5f8a", lightblue: "#add8e6 #87ceeb #bfd9ee #c9e4f5 #8ab6dc", blue: "#0000ff #1e40af #1e90ff #4169e1 #3b82f6 #0047ab", turquoise: "#40e0d0 #008080 #20b2aa #00ced1 #7fdbd4 #00ffff #0f5f63",
  green: "#008000 #006400 #2e8b57 #3cb371 #6b8e23 #556b2f #808000 #90ee90 #32cd32 #00ff00 #9caf88 #b5d99c #a4c639 #b0bf1a #98ff98 #4b5320", yellow: "#ffff00 #ffd700 #fff176 #f4d03f #ffeb3b #fff59d #d4a017", orange: "#ff8c00 #ffa500 #ff7f50 #e2711d #cc5500 #ffb074 #ff6b35",
  red: "#ff0000 #dc143c #b22222 #e53935 #a81c1c", burgundy: "#800020 #800000 #5a1020 #4a0e1c #7b1e3a #8b0000", pink: "#ffc0cb #ff69b4 #ff1493 #f8bbd0 #e8a0b4 #d8848c #c71585 #ffb6a3 #fa8072 #e75480", purple: "#800080 #4b0082 #9370db #c8a2c8 #e6e6fa #9b59b6 #5b2a86 #b39ddb #ba55d3 #ee82ee #ff00ff #3d1f4e",
  gold: "#c5a253 #b08d3c #a67c1e", silver: "#c0c0c0 #cfd2d8 #d3d3d3",
};
type Lab = [number, number, number];
/** In OKLab the distance between two colours is close to how different they look. */
function lab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as Lab;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
let points: [NamedColor, Lab][] | undefined;
const known = new Map<string, NamedColor>();
/** A difference in lightness changes a colour's name less than the same difference in hue. */
const far = (a: Lab, b: Lab) => ((a[0] - b[0]) * 0.6) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export const isExact = (c: Color): c is `#${string}` => c[0] === "#";
/** The named colour that a colour counts as. */
export function family(c: Color): NamedColor {
  if (!isExact(c)) return c;
  const seen = known.get(c);
  if (seen) return seen;
  points ??= COLOR_KEYS.flatMap((k) => [COLORS[k][1], ...SHADES[k].split(" ")].map((h): [NamedColor, Lab] => [k, lab(h)]));
  const at = lab(c), best = points.reduce((a, b) => (far(b[1], at) < far(a[1], at) ? b : a))[0];
  if (known.size > 5000) known.clear();
  known.set(c, best);
  return best;
}
/** How a colour is drawn, and how it is called. */
export const paint = (c: Color): string => (isExact(c) ? c : COLORS[c][1]);
export const colorName = (c: Color): string => COLORS[family(c)][0];
/** The names of a garment's colours, each once. */
export const families = (list: Color[]): NamedColor[] => [...new Set(list.map(family))];

/** A name made of what is known, for a garment nobody named. */
export const autoName = (g: { type: Type; subtype?: string; colors: Color[] }): string =>
  `${(g.subtype && SUBTYPES[g.type][g.subtype]) || (g.type === "bottom" ? "חלק תחתון" : TYPES[g.type])}${g.colors.length ? `, ${families(g.colors).map((c) => COLORS[c][0]).join(" ו")}` : ""}`;
