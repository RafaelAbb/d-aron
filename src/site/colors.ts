// Colours on the page: a named one is a press, and any other comes from the phone's own colour picker.
import { colorName, families, isExact, paint } from "../core/color.ts";
import type { Color } from "../core/words.ts";
import { esc } from "./ui.ts";

/** The colours of a garment or a set, as they are, with their names for whoever does not see them. */
export const swatches = (list: Color[]) => `<span class="sws">${[...new Set(list)].map((c) => `<i style="--c:${paint(c)}"><span class="sr">${colorName(c)}</span></i>`).join("")}</span>`;
export const ownName = (c: Color) => `${colorName(c)} מותאם`;
export const exact = (list: Color[]) => list.filter(isExact);
/** The most colours that a garment has. */
export const MOST = 4;
/** Opens the phone's picker. `form` says whose colour it is when the choice comes back. It starts from a colour that is already there. */
export const picker = (form: "draft" | "garment", now: Color[]) => `<input type="color" data-own="${form}" value="${paint(now.at(-1) ?? "#3a7d44")}" aria-label="צבע מותאם" ${now.length >= MOST ? "disabled" : ""}>`;
/** Stands after the colours. Some phones tell of every step in the picker as if it were the last one, so a colour is added only by a press here. */
export const adder = (form: "draft" | "garment", now: Color[]) => (now.length >= MOST ? '<p class="note">אפשר עד ארבעה צבעים. הורדה של אחד מפנה מקום.</p>' : `<button class="ghost wide" data-own-add="${form}" hidden></button>`);
/** What an exact colour counts as, in a line under the colours; empty when there is none. */
export const counted = (list: Color[]) => (exact(list).length ? `<p class="note">בסינון ובהתאמה, צבע מותאם נחשב לצבע הקרוב: ${esc(families(exact(list)).map(colorName).join(", "))}.</p>` : "");
/** Hears the picker, and gives the colour to `taken` when they press to add it. */
export function watchPicker(box: HTMLElement, form: "draft" | "garment", taken: (c: Color) => void) {
  const button = () => box.querySelector<HTMLButtonElement>(`[data-own-add="${form}"]`);
  const show = (e: Event) => {
    const t = e.target as HTMLInputElement, b = button();
    if (t.dataset?.own !== form || !b || !/^#[0-9a-f]{6}$/i.test(t.value)) return;
    const c = t.value.toLowerCase() as Color;
    t.parentElement!.style.setProperty("--c", c);
    b.dataset.c = c; b.hidden = false; b.innerHTML = `<i class="dot" style="--c:${c}"></i>להוסיף את הצבע, קרוב ל${esc(colorName(c))}`;
  };
  // "click": the colour that the picker opens on may be the one they want, and accepting it tells nothing.
  for (const on of ["click", "input", "change"]) box.addEventListener(on, show);
  box.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-own-add]"); if (b && b === button()) taken(b.dataset.c as Color); });
}
