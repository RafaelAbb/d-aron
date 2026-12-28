// Where each garment of a set hangs, in real lengths and one scale, so a coat is longer than a shirt. The site
// draws a set with it, and so does the picture that an agent gets.
import type { Type } from "./words.ts";

/** Left, top, width and height, in the frame's own units. */
export type Rect = [x: number, y: number, w: number, h: number];
export const FRAME = { width: 450, height: 505 } as const;
/** The middles of the two hangers: the clothes, and the jacket beside them. */
export const BODY = 312, SIDE = 116;
/** What is drawn first is behind. */
export const ORDER: Type[] = ["bottom", "top", "dress", "outer", "bag", "hat", "shoes"];
/** About how long each kind of garment is, in centimetres (a hat and a bag: how wide). Only for drawing. */
const LENGTH: Record<Type, number> = { top: 66, bottom: 100, dress: 104, outer: 74, shoes: 29, hat: 30, bag: 32 };
const LENGTH_OF: Record<string, number> = { tank: 58, tshirt: 62, shirt: 70, skirt: 74, shorts: 46, short: 88, long: 132, jacket: 60, coat: 92, boots: 34 };
const UNIT = 2.7, TOP = 42, FLOOR = 500;

/** `shape`: the width of a garment's picture for each part of its height. Tops and bottoms on one hanger, the jacket on another, and shoes, a hat and a bag below. */
export function places(set: Partial<Record<Type, { subtype: string; shape: number }>>): Partial<Record<Type, Rect>> {
  const b: Partial<Record<Type, Rect>> = {}, cm = (t: Type) => LENGTH_OF[set[t]!.subtype] ?? LENGTH[t];
  const hang = (t: Type, middle: number, y: number) => { if (!set[t]) return; let h = cm(t) * UNIT, w = h * set[t].shape; const most = t === "outer" ? 215 : 250; if (w > most) { h *= most / w; w = most; } b[t] = [middle - w / 2, y, w, h]; };
  hang("dress", BODY, TOP); hang("top", BODY, TOP); hang("bottom", BODY, b.top ? TOP + b.top[3] - 24 : 190); hang("outer", SIDE, TOP);
  for (const [t, middle] of [["shoes", 164], ["hat", 58], ["bag", 58]] as const) {
    if (!set[t]) continue;
    const { shape } = set[t], long = cm(t) * UNIT * 1.32; let w = t === "shoes" ? long * shape : long, h = w / shape;
    const most = Math.min(1, 104 / w, 118 / h); w *= most; h *= most;
    b[t] = [middle - w / 2 + (t === "bag" && set.hat ? -34 : 0), FLOOR - h, w, h];
  }
  return b;
}
