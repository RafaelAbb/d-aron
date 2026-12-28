// Clothes drawn on the rail: a set hangs in real lengths and one scale, so a coat is longer than a shirt.
import { BODY, FRAME, ORDER, places, SIDE, type Rect } from "../core/place.ts";
import type { Outfit, Type } from "../core/words.ts";
import { by, S, typeName, type Item, type Pic } from "./state.ts";
import { calm, esc, ic, qa } from "./ui.ts";

export const HOOK = '<path d="M25 72V36c0-7 9-8 9-17a9 9 0 0 0-18 0" fill="none" style="stroke:var(--hook)" stroke-width="2.6" stroke-linecap="round"/>';
export const pic = (g: Item, alt = "") => (g.photo ? `<img src="${esc(g.photo.url)}" alt="${esc(alt)}" draggable="false" loading="lazy"${g.photo.kind === "original" ? ' class="whole"' : ""}>` : `<span class="nopic">${ic("hanger")}</span>`);
export const img = (p: Pic, alt = "") => `<img src="${esc(p.url)}" alt="${esc(alt)}" draggable="false">`;

const shape = (g: Item) => (g.photo ? g.photo.width / g.photo.height : 0.8);
const pc = (v: number) => `${v.toFixed(2)}%`;
const at = ([x, y, w, h]: Rect) => `left:${pc((x / FRAME.width) * 100)};top:${pc((y / FRAME.height) * 100)};width:${pc((w / FRAME.width) * 100)};height:${pc((h / FRAME.height) * 100)}`;
const where = (o: Outfit) => places(Object.fromEntries(ORDER.flatMap((t) => { const g = by(o[t]); return g ? [[t, { subtype: g.subtype, shape: shape(g) }]] : []; })));
const EMPTY: Partial<Record<Type, Rect>> = { outer: [SIDE - 60, 86, 120, 120], top: [BODY - 60, 70, 120, 96], bottom: [BODY - 60, 260, 120, 120], shoes: [126, 420, 76, 76], hat: [16, 332, 76, 76], bag: [20, 420, 76, 76] };
const hook = (x: number) => `<svg class="hook" viewBox="0 0 50 72" style="${at([x - 25, -10, 50, 72])}">${HOOK}</svg>`;

/** A set on the rail. `live`: each garment can be pressed, and what is missing can be added. */
export function look(o: Outfit, live: boolean): string {
  const b = where(o), side: Type[] = ["outer"], body: Type[] = ["bottom", "top", "dress"], low: Type[] = ["shoes", "hat", "bag"], has = (t: Type) => S.c.garments.some((g) => g.type === t && g.state === "in");
  const draw = (l: Type[]) => l.filter((t) => b[t]).map((t, i) => `<span class="g" data-s="${t}" style="${at(b[t]!)};z-index:${ORDER.indexOf(t) + 1};--i:${i + (l === side ? 1 : 0)}">${pic(by(o[t])!, live ? "" : by(o[t])!.name)}</span>`).join("");
  let press = "";
  if (live) {
    for (const t of ORDER) if (b[t]) { const r: Rect = [...b[t]!]; if (t === "bottom" && b.top) { r[1] += 24; r[3] -= 24; } press += `<button class="zone" data-a="swap" data-t="${t}" style="${at(r)};z-index:${20 + ORDER.indexOf(t)}" aria-label="להחליף: ${esc(by(o[t])!.name)}"></button>`; }
    for (const t of Object.keys(EMPTY) as Type[]) if (!b[t] && has(t) && !(b.dress && (t === "top" || t === "bottom"))) press += `<button class="zone add" data-a="swap" data-t="${t}" style="${at(EMPTY[t]!)};z-index:18" aria-label="להוסיף: ${typeName(t)}">${ic("plus")}</button>`;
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
