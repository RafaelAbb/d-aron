// Clothes drawn on the rail: a set hangs in real lengths and one scale, so a coat is longer than a shirt.
import { BODY, FRAME, ORDER, places, SIDE, type Rect } from "../core/place.ts";
import type { Outfit, Type } from "../core/words.ts";
import { allInWash, by, LACK, lacks, S, typeName, washing, type Item, type Pic } from "./state.ts";
import { calm, esc, ic, qa } from "./ui.ts";

export const HOOK = '<path d="M25 72V36c0-7 9-8 9-17a9 9 0 0 0-18 0" fill="none" style="stroke:var(--hook)" stroke-width="2.6" stroke-linecap="round"/>';
export const pic = (g: Item, alt = "") => (g.photo ? `<img src="${esc(g.photo.url)}" alt="${esc(alt)}" draggable="false" loading="lazy"${g.photo.kind === "original" ? ' class="whole"' : ""}>` : `<span class="nopic">${ic("hanger")}</span>`);
export const img = (p: Pic, alt = "") => `<img src="${esc(p.url)}" alt="${esc(alt)}" draggable="false">`;

const shape = (g: Item) => (g.photo ? g.photo.width / g.photo.height : 0.8);
const pc = (v: number) => `${v.toFixed(2)}%`;
const at = ([x, y, w, h]: Rect) => `left:${pc((x / FRAME.width) * 100)};top:${pc((y / FRAME.height) * 100)};width:${pc((w / FRAME.width) * 100)};height:${pc((h / FRAME.height) * 100)}`;
const where = (o: Outfit) => places(Object.fromEntries(ORDER.flatMap((t) => { const g = by(o[t]); return g ? [[t, { subtype: g.subtype, shape: shape(g) }]] : []; })));
const EMPTY: Partial<Record<Type, Rect>> = { outer: [SIDE - 60, 86, 120, 120], top: [BODY - 60, 70, 120, 96], bottom: [BODY - 60, 260, 120, 120], shoes: [126, 420, 76, 76], hat: [16, 332, 76, 76], bag: [20, 420, 76, 76] };
/** The outline of each kind of garment, for a place that is empty because the closet has none. */
const SHAPES: Record<Type, [w: number, h: number, d: string]> = {
  top: [100, 96, "M34 5 10 19 2 45l15 6 7-10v50h52V41l7 10 15-6-8-26L66 5c-4 11-28 11-32 0z"],
  outer: [100, 112, "M35 5 12 18 3 76l15 4 6-32v58h52V48l6 32 15-4-9-58L65 5 50 28zM50 28v78M57 52v.1M57 72v.1"],
  bottom: [74, 116, "M13 4h48l8 107H44L37 42l-7 69H5zM12 16h50"],
  dress: [92, 130, "M30 5c3 13 29 13 32 0l10 8-7 34 22 77H5l22-77-7-34zM27 47h38"],
  shoes: [100, 58, "M7 12c10 6 22 4 30-5l25 22c11 7 31 4 32 20v3H6V28zM6 44h87M44 20l-7 6M53 27l-7 6"],
  hat: [100, 58, "M5 44c14 8 76 8 90 0-7-5-17-5-21-7l-7-25C58 5 42 5 33 12l-7 25c-4 2-14 2-21 7zM27 34c13 5 33 5 46 0"],
  bag: [82, 88, "M10 34h62l6 49H4zM25 42V24a16 16 0 0 1 32 0v18"],
};
export const shapeOf = (t: Type) => { const [w, h, d] = SHAPES[t]; return `<svg class="shape" viewBox="-3 -3 ${w + 6} ${h + 6}" aria-hidden="true"><path d="${d}" vector-effect="non-scaling-stroke"/></svg>`; };
/** Where each outline stands. The words are under it. */
const LACKING: Partial<Record<Type, Rect>> = { outer: [SIDE - 66, 42, 132, 172], top: [BODY - 70, 42, 140, 158], bottom: [BODY - 62, 232, 124, 164], shoes: [112, 418, 104, 82], hat: [8, 318, 104, 82], bag: [8, 404, 104, 96] };
const hook = (x: number) => `<svg class="hook" viewBox="0 0 50 72" style="${at([x - 25, -10, 50, 72])}">${HOOK}</svg>`;

/** A set on the rail. `live`: each garment can be pressed, and what is missing can be added. */
export function look(o: Outfit, live: boolean): string {
  const b = where(o), side: Type[] = ["outer"], body: Type[] = ["bottom", "top", "dress"], low: Type[] = ["shoes", "hat", "bag"], has = (t: Type) => S.c.garments.some((g) => g.type === t && g.state === "in");
  const draw = (l: Type[]) => l.filter((t) => b[t]).map((t, i) => `<span class="g" data-s="${t}" style="${at(b[t]!)};z-index:${ORDER.indexOf(t) + 1};--i:${i + (l === side ? 1 : 0)}">${pic(by(o[t])!, live ? "" : by(o[t])!.name)}</span>`).join("");
  let press = "";
  if (live) {
    for (const t of ORDER) if (b[t]) { const r: Rect = [...b[t]!]; if (t === "bottom" && b.top) { r[1] += 24; r[3] -= 24; } press += `<button class="zone" data-a="swap" data-t="${t}" style="${at(r)};z-index:${20 + ORDER.indexOf(t)}" aria-label="להחליף: ${esc(by(o[t])!.name)}"></button>`; }
    for (const t of Object.keys(EMPTY) as Type[]) {
      if (b[t] || (b.dress && (t === "top" || t === "bottom"))) continue;
      const wash = allInWash(t);
      if (has(t)) press += `<button class="zone add" data-a="swap" data-t="${t}" style="${at(EMPTY[t]!)};z-index:18" aria-label="להוסיף: ${typeName(t)}">${ic("plus")}</button>`;
      // No outline where something else stands: a dress that is offered in place of a top, below, and a hat and a bag that share a corner.
      else if ((wash || lacks(t)) && !(t === "top" && !b.bottom && has("dress")) && !(t === "bag" && b.hat) && !(t === "hat" && b.bag)) press += `<button class="lack${wash ? " wash" : ""}" data-a="${wash ? "in-wash" : "lack"}" data-t="${t}" style="${at(LACKING[t]!)};z-index:18"${wash ? ` aria-label="${washing(t)}"` : ""}>${shapeOf(t)}<span>${!wash ? LACK[t] : t === "shoes" || t === "hat" || t === "bag" ? "בכביסה" : washing(t)}</span></button>`;
    }
    // A dress is offered from the place of a top. In a closet with dresses and no tops, it is offered by itself.
    if (!b.dress && !b.top && !b.bottom && has("dress") && !has("top")) press += `<button class="zone add" data-a="swap" data-t="dress" style="${at(EMPTY.top!)};z-index:18" aria-label="להוסיף: ${typeName("dress")}">${ic("plus")}</button>`;
  }
  return `<div class="look"><div class="swing" style="transform-origin:${pc((BODY / FRAME.width) * 100)} 0">${hook(BODY)}${draw(body)}</div>${b.outer || live ? `<div class="swing" style="transform-origin:${pc((SIDE / FRAME.width) * 100)} 0">${hook(SIDE)}${draw(side)}</div>` : ""}${draw(low)}${press}</div>`;
}

/** A finger that passes over the clothes makes them swing on their hangers. */
export function swing(box: HTMLElement) {
  if (calm()) return;
  const state = [{ a: 0, v: 0 }, { a: 0, v: 0 }];
  let last: number | null = null, running = false;
  const frame = () => {
    const els = qa(".swing", box);
    let moving = false;
    els.forEach((e, i) => { const s = state[i]!; s.v = (s.v - s.a * (i ? 0.05 : 0.038)) * 0.955; s.a += s.v; if (Math.abs(s.a) > 0.03 || Math.abs(s.v) > 0.03) moving = true; e.style.transform = `rotate(${s.a.toFixed(2)}deg)`; });
    if (moving && box.isConnected) requestAnimationFrame(frame); else { running = false; for (const e of els) e.style.transform = ""; }
  };
  box.addEventListener("pointermove", (e) => {
    if (last !== null) { const d = Math.max(-14, Math.min(14, e.clientX - last)); for (const s of state) s.v = Math.max(-1.6, Math.min(1.6, s.v - d * 0.05)); if (!running && Math.abs(d) > 1) { running = true; requestAnimationFrame(frame); } }
    last = e.clientX;
  }, { passive: true });
  for (const n of ["pointerleave", "pointerup", "pointercancel"]) box.addEventListener(n, () => { last = null; });
}
const middle = (e: Element) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
/** Brings one of a row's children to its middle. */
export function slideTo(row: HTMLElement, i: number, smooth = true) { const e = row.children[Math.max(0, Math.min(row.children.length - 1, i))]; if (e) row.scrollBy({ left: middle(e) - middle(row), behavior: smooth && !calm() ? "smooth" : "auto" }); }
export { middle };
