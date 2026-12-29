// The parts every screen uses: finding elements, icons, sheets, messages, and one place for every tap.
export const $ = (id: string) => document.getElementById(id)!;
export const maybe = (id: string) => document.getElementById(id);
export const q = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s);
export const qa = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<T>(s)];
/** Text on its way into the page. Names and notes may come from an agent: they are always shown as text. */
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
const small = (e: Error) => e.message;

const PATHS = {
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>', hanger: '<path d="M12 9.5c0-1.5 2-1.7 2-3.5a2 2 0 0 0-4 0M12 9.5 21 16a1.3 1.3 0 0 1-.8 2.4H3.8A1.3 1.3 0 0 1 3 16z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  umbrella: '<path d="M12 3v1.2M3.5 12.4a8.5 8.5 0 0 1 17 0zM12 12.4v6.1a2 2 0 0 0 4 0"/>',
  left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>', filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  wash: '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="13.5" r="4.5"/><path d="M8 6.5h.01M8.5 13.5c1.2-1 2.3 1 3.5 0s2.3 1 3.5 0"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', crop: '<path d="M7 3v14h14M3 7h14v14"/>', redo: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m4 18 5-5 3.5 3.5L16 13l4.5 4.5"/>', spark: '<path d="M12 3c.8 5 3 7.2 8 8-5 .8-7.2 3-8 8-.8-5-3-7.2-8-8 5-.8 7.2-3 8-8z"/>', pin: '<path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01"/>', list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.2 2.6 3.5 5.5"/>', bot: '<rect x="4" y="8" width="16" height="11" rx="3.5"/><path d="M12 8V4M9 13v1.5M15 13v1.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', ref: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4.5h-4.5"/>', key: '<circle cx="8" cy="15" r="4.5"/><path d="m11.5 11.5 8-8M16 7l3 3"/>', server: '<rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/><path d="M7.5 7.5h.01M7.5 16.5h.01"/>',
};
export type Icon = keyof typeof PATHS;
export const ic = (k: Icon, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[k]}</svg>`;

let toastTimer = 0;
export function toast(t: string) { $("toast").textContent = t; $("toast").classList.add("on"); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => $("toast").classList.remove("on"), 2800); }

/** Runs something that draws part of the page again. A button that was in use and was drawn anew is in use again. */
export function redrawn(fn: () => void) {
  const was = document.activeElement as HTMLElement | null, d = was?.dataset ?? {};
  fn();
  if (!was || was === document.body || was.isConnected || !d.a) return;
  find(d)?.focus({ preventScroll: true });
}
const find = (d: DOMStringMap) => q<HTMLElement>(["a", "id", "t", "f", "v"].filter((k) => d[k] !== undefined).map((k) => `[data-${k}="${CSS.escape(d[k]!)}"]`).join(""), $(isOpen() ? "sheet" : "app"));

// ----- sheets: the page behind is frozen and dimmed, and a tap on it closes -----
let scrolled = 0, focused: Element | null = null, goBack: (() => void) | null = null;
export const isOpen = () => document.body.classList.contains("open");
export function sheet(title: string, html: string, o: { tall?: boolean; back?: (() => void) | null } = {}) {
  const was = isOpen();
  if (!was) { focused = document.activeElement; scrolled = scrollY; document.body.style.top = `-${scrolled}px`; document.body.classList.add("lock", "open"); $("app").inert = true; $("sheet").inert = false; }
  goBack = o.back ?? null;
  maybe("bk")?.remove();
  $("st").textContent = title;
  if (goBack) $("st").insertAdjacentHTML("beforebegin", `<button id="bk" data-a="sheet-back" aria-label="חזרה">${ic("right")}</button>`);
  $("in").innerHTML = html;
  $("in").scrollTop = 0;
  $("sheet").className = o.tall ? "tall" : "";
  $("sheet").style.transform = "";
  $("st").focus({ preventScroll: true });
}
export function closeSheet() {
  if (!isOpen()) return;
  document.body.classList.remove("lock", "open");
  document.body.style.top = "";
  $("app").inert = false; $("sheet").inert = true; $("sheet").style.transform = "";
  scrollTo(0, scrolled);
  const to = focused instanceof HTMLElement ? (focused.isConnected ? focused : focused.dataset.a ? find(focused.dataset) : null) : null;
  (to ?? $("v")).focus({ preventScroll: true });
}

// ----- one place for every tap: a button says what it does with data-a, and with what in its other data -----
type Act = (b: HTMLElement, d: DOMStringMap) => unknown;
const acts = new Map<string, Act>();
export const on = (list: Record<string, Act>) => { for (const [k, f] of Object.entries(list)) acts.set(k, f); };
/** Runs something that may be refused. The words of the refusal go to the form's own line, or to a short message. */
export async function attempt<T>(fn: () => Promise<T>, o: { button?: HTMLButtonElement | null; line?: Element | null } = {}): Promise<T | undefined> {
  if (o.line) o.line.textContent = "";
  if (o.button) { if (o.button.disabled) return undefined; o.button.disabled = true; o.button.classList.add("busy"); }
  try { return await fn(); } catch (e) { if (o.line?.isConnected) o.line.textContent = small(e as Error); else toast(small(e as Error)); return undefined; } finally { if (o.button) { o.button.disabled = false; o.button.classList.remove("busy"); } }
}
export async function copyText(t: string) { try { await navigator.clipboard.writeText(t); toast("הועתק"); } catch { toast("לא הצלחתי להעתיק. אפשר לסמן ולהעתיק ביד"); } }

export function watchUi(refresh: () => Promise<void>) {
  $("x").innerHTML = ic("x");
  on({ "sheet-back": () => goBack?.(), shut: closeSheet, copy: (_b, d) => copyText(d.v!) });
  document.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>("button");
    if (!b || b.disabled) return;
    if (b.id === "x") return closeSheet();
    const act = acts.get(b.dataset.a ?? "");
    if (act) void Promise.resolve(act(b, b.dataset)).catch((x: Error) => toast(small(x)));
  });
  $("veil").addEventListener("click", closeSheet);
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

  // A sheet closes by dragging it down from its top edge.
  const grab = $("grab"), s = $("sheet");
  let from: number | null = null;
  grab.onpointerdown = (e) => { if ((e.target as Element).closest("button")) return; from = e.clientY; grab.setPointerCapture(e.pointerId); s.style.transition = "none"; };
  grab.onpointermove = (e) => { if (from !== null) s.style.transform = `translateY(${Math.max(0, e.clientY - from)}px)`; };
  grab.onpointerup = grab.onpointercancel = (e) => { if (from === null) return; const moved = e.clientY - from; from = null; s.style.transition = ""; s.style.transform = ""; if (moved > 90) closeSheet(); };

  // Pulling past the top of the page refreshes it.
  const p = $("ptr"), at = (d: number) => { p.style.transform = `translateY(${d - 70}px) rotate(${d * 3}deg)`; };
  let start: number | null = null, x0 = 0, dy = 0, busy = false;
  p.innerHTML = ic("ref");
  addEventListener("touchstart", (e) => { start = !busy && !isOpen() && scrollY <= 0 && e.touches.length === 1 ? e.touches[0]!.clientY : null; x0 = e.touches[0]!.clientX; dy = 0; }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (start === null) return;
    dy = e.touches[0]!.clientY - start;
    const dx = Math.abs(e.touches[0]!.clientX - x0);
    if (dy <= 0 || scrollY > 0 || (dx > Math.abs(dy) && dy < 30)) { at(0); if (dx > 12 && dy < 12) start = null; return; }
    p.style.transition = "";
    at(Math.min(96, dy * 0.5));
    if (dy > 8 && e.cancelable) e.preventDefault();
  }, { passive: false });
  addEventListener("touchend", async () => {
    if (start === null) return;
    start = null;
    p.style.transition = "transform .25s";
    if (dy < 130) return at(0);
    busy = true;
    p.style.transform = "translateY(0)"; p.classList.add("spin");
    await attempt(refresh);
    p.classList.remove("spin"); at(0); busy = false;
  });
}
