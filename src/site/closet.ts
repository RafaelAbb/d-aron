// The whole closet: a rail that turns under the finger, or a grid, with filters.
import { colorName, families } from "../core/color.ts";
import { COLOR_KEYS, COLORS, SLOTS, STATES, STYLES, SUBTYPES, TYPES, type NamedColor, type Type } from "../core/words.ts";
import { HOOK, middle, pic, shapeOf, slideTo } from "./look.ts";
import { ago, guest, lacks, S, type Item } from "./state.ts";
import { $, esc, ic, isOpen, maybe, on, qa, sheet } from "./ui.ts";

const CATS: [string, string][] = [["all", "הכול"], ["top", "חולצות"], ["bottom", "מכנסיים וחצאיות"], ["dress", "שמלות"], ["outer", "ג'קטים"], ["shoes", "נעליים"], ["acc", "תיקים וכובעים"]];
const F = S.filter;
const inCat = (g: Item) => S.cat === "all" || g.type === S.cat || (S.cat === "acc" && (g.type === "bag" || g.type === "hat"));
/** A word without what changes in Hebrew between "לבן", "לבנה" and "לבנות", so that each finds the others. */
const stem = (w: string) => { const x = w.toLowerCase().replace(/[ךםןףץ]/g, (c) => "כמנפצ"["ךםןףץ".indexOf(c)]!); return x.length > 3 ? x.replace(/(ימ|ות|ה|ת)$/, "") : x; };
export const clearFilters = () => void Object.assign(F, { colors: [], state: "", text: "" });
const words = (s: string) => s.replace(/[׳’‘`]/g, "'").split(/[\s,]+/).filter(Boolean).map(stem);
const said = (g: Item) => words(`${g.name} ${g.type !== "bottom" ? TYPES[g.type] : g.subtype === "skirt" ? "" : g.subtype ? "מכנסיים" : TYPES.bottom} ${SUBTYPES[g.type][g.subtype] ?? ""} ${g.colors.map(colorName).join(" ")} ${g.styles.map((x) => STYLES[x]).join(" ")} ${g.note}`);
const found = (g: Item, text: string) => { const has = said(g); return words(text).every((w) => has.some((x) => x.startsWith(w))); };
const shown = () => S.c.garments.filter((g) => inCat(g) && (F.state ? g.state === F.state : g.state !== "out") && (!F.colors.length || families(g.colors).some((c) => F.colors.includes(c))) && found(g, F.text));
const filters = () => F.colors.length + (F.state ? 1 : 0) + (F.text.trim() ? 1 : 0);
const count = (n: number) => (n === 1 ? "בגד אחד" : `${n} בגדים`);
const tag = (g: Item) => (g.state === "in" ? "" : `<span class="tag">${ic(g.state === "wash" ? "wash" : g.state === "waiting" ? "clock" : "x")}${STATES[g.state]}</span>`);
const modeLabel = () => (S.view === "grid" ? "תצוגת קולב" : "תצוגת רשת");

export const closetScreen = () => `<div class="pad"><header class="top"><div><h1>${guest() ? `הארון של ${esc(S.c.owner)}` : "הארון"}</h1></div><button class="round" data-a="view" id="mode" aria-label="${modeLabel()}">${ic(S.view === "grid" ? "hanger" : "grid")}</button><button class="round" data-a="filter" id="fbtn" aria-label="סינון" aria-pressed="${!!filters()}">${ic("filter")}</button></header></div>
  <div class="scroll" id="cats">${CATS.map(([k, n]) => `<button class="chip" data-a="cat" data-v="${k}" aria-pressed="${S.cat === k}">${n}</button>`).join("")}</div><div id="list"></div><div id="lk"></div>`;

/** The kinds of clothes that this closet has none of. In a category, only its own. */
const lacking = (): Type[] => (guest() || filters() ? [] : SLOTS.filter((t) => lacks(t) && (S.cat === "all" || S.cat === t || (S.cat === "acc" && (t === "bag" || t === "hat")))));
const lacksRow = (l: Type[]) => (l.length ? `<section class="lacks"><h2 class="pad">עוד אין בארון</h2><div class="scroll">${l.map((t) => `<button class="lack flat" data-a="lack" data-t="${t}" aria-label="אין ${TYPES[t]}. להוסיף">${shapeOf(t)}<span>${TYPES[t]}</span></button>`).join("")}</div></section>` : "");
export function drawList() {
  const el = maybe("list");
  if (!el) return;
  const a = shown(), m = $("mode");
  $("lk").innerHTML = lacksRow(lacking());
  $("fbtn").setAttribute("aria-pressed", String(!!filters()));
  m.innerHTML = ic(S.view === "grid" ? "hanger" : "grid"); m.setAttribute("aria-label", modeLabel());
  if (!a.length) { el.innerHTML = `<div class="nofit"><h2>אין כאן בגדים</h2><p class="mut">${filters() ? "שום בגד לא עונה על הסינון." : "עוד לא נוסף בגד מהסוג הזה."}</p>${filters() ? '<button class="ghost" data-a="clear-filter">לנקות סינון</button>' : ""}</div>`; return; }
  if (S.view === "grid") { el.innerHTML = `<div class="grid pad">${a.map((g, n) => `<button class="tile" style="--i:${Math.min(n, 12)}" data-a="garment" data-id="${g.id}">${tag(g)}<span class="im${g.state === "in" ? "" : " off"}">${pic(g)}</span><b>${esc(g.name)}</b>${guest() ? "" : `<small>${ago(g.daysSinceWorn)}</small>`}</button>`).join("")}</div>`; return; }
  el.innerHTML = `<div class="stage rackbox"><div class="rail"></div><div class="rack" id="rk" tabindex="0" aria-label="החלקה בין בגדים">${a.map((g) => { const shelf = ["shoes", "bag", "hat"].includes(g.type); return `<button class="hang${shelf ? " shelf" : ""}" data-a="hang" data-id="${g.id}" aria-label="${esc(g.name)}"><span>${shelf ? "" : `<svg class="hk" viewBox="-23 0 96 62">${HOOK}${g.type === "bottom" ? '<path d="M-6 60H56" style="stroke:var(--hook)" stroke-width="3" stroke-linecap="round"/>' : ""}</svg>`}<span class="im${g.state === "in" ? "" : " off"}">${pic(g)}</span></span></button>`; }).join("")}</div></div><div class="cap" id="cap"></div>`;
  turn($("rk"), a);
}
/** The rail in depth: the garment in the middle faces front, the others turn aside. */
function turn(rk: HTMLElement, a: Item[]) {
  const spans = qa(".hang>span", rk), W = 210;
  let cur = -1, speed = 0, last = rk.scrollLeft, frame = 0;
  const draw = () => {
    frame = 0;
    const c = middle(rk);
    speed = speed * 0.8 + (rk.scrollLeft - last) * 0.2; last = rk.scrollLeft;
    let best = 0, least = Infinity;
    [...rk.children].forEach((e, i) => {
      const d = (middle(e) - c) / W, far = Math.abs(d), side = Math.sign(d), k = Math.min(1, far), s = spans[i]!;
      if (far < least) { least = far; best = i; }
      if (far > 3) { s.style.visibility = "hidden"; return; }
      s.style.visibility = "";
      (e as HTMLElement).style.zIndex = String(50 - Math.round(far * 10));
      s.style.transform = `perspective(900px) translateX(${(-side * (k * 58 + Math.max(0, far - 1) * 128)).toFixed(1)}px) translateZ(${(-k * 110).toFixed(0)}px) rotateY(${(side * k * 58).toFixed(1)}deg) rotateZ(${(-speed * 0.12).toFixed(2)}deg)`;
      s.style.opacity = String(far > 2 ? Math.max(0, 3 - far) : 1);
    });
    if (best !== cur) { cur = best; const g = a[best]!; S.onRail = g.id; $("cap").innerHTML = `<h2>${esc(g.name)}</h2><p class="mut">${g.state !== "in" ? STATES[g.state] : guest() ? "" : ago(g.daysSinceWorn)}</p><button class="txt" data-a="garment" data-id="${g.id}">לפרטים</button>`; }
    if (Math.abs(speed) > 0.1 && rk.isConnected) frame = requestAnimationFrame(draw);
  };
  rk.addEventListener("scroll", () => { if (!frame) frame = requestAnimationFrame(draw); }, { passive: true });
  const at = a.findIndex((g) => g.id === S.onRail);
  slideTo(rk, at < 0 ? Math.min(2, a.length - 1) : at, false);
  last = rk.scrollLeft;
  draw();
}

const filterFoot = () => { const b = maybe("fgo"); if (b) b.textContent = `להציג ${count(shown().length)}`; };
function filterSheet() {
  const colors = COLOR_KEYS.filter((c) => S.c.garments.some((g) => families(g.colors).includes(c)));
  sheet("סינון", `<label>חיפוש<input type="text" id="ft" value="${esc(F.text)}" placeholder="למשל: חולצה לבנה" autocomplete="off"></label><h3>צבע</h3><div class="wrap">${colors.map((c) => `<button class="chip" data-a="f-color" data-v="${c}" aria-pressed="${F.colors.includes(c)}"><i style="--c:${COLORS[c][1]}"></i>${COLORS[c][0]}</button>`).join("")}</div>
  ${guest() ? "" : `<h3>מצב</h3><div class="wrap">${Object.entries(STATES).map(([k, n]) => `<button class="chip" data-a="f-state" data-v="${k}" aria-pressed="${F.state === k}">${n}</button>`).join("")}</div>`}<div class="two gap"><button class="ghost" data-a="clear-filter">לנקות</button><button class="go" data-a="shut" id="fgo"></button></div>`);
  filterFoot();
  ($("ft") as HTMLInputElement).oninput = (e) => { F.text = (e.target as HTMLInputElement).value; filterFoot(); drawList(); };
}
export function watchCloset(openGarment: (id: string) => void) {
  on({
    view: () => { S.view = S.view === "grid" ? "rail" : "grid"; drawList(); },
    cat: (b, d) => { S.cat = d.v!; for (const x of qa('[data-a="cat"]')) x.setAttribute("aria-pressed", String(x === b)); drawList(); },
    hang: (b, d) => { if (d.id === S.onRail) return openGarment(d.id!); const rk = $("rk"); slideTo(rk, [...rk.children].indexOf(b)); },
    filter: filterSheet,
    "f-color": (b, d) => { const c = d.v as NamedColor; F.colors = F.colors.includes(c) ? F.colors.filter((x) => x !== c) : [...F.colors, c]; b.setAttribute("aria-pressed", String(F.colors.includes(c))); filterFoot(); drawList(); },
    "f-state": (_b, d) => { F.state = F.state === d.v ? "" : d.v!; for (const x of qa('[data-a="f-state"]')) x.setAttribute("aria-pressed", String(x.dataset.v === F.state)); filterFoot(); drawList(); },
    "clear-filter": () => { clearFilters(); drawList(); if (isOpen()) filterSheet(); },
  });
}
