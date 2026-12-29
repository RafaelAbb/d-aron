// Adding a garment: a photo, a form filled by pressing, and then the background comes off and waits for a yes.
import { autoName, colorName, isExact, paint } from "../core/color.ts";
import { COLOR_KEYS, COLORS, PATTERNS, STYLES, SUBTYPES, TYPES, type Color, type Pattern, type Style, type Type } from "../core/words.ts";
import { api } from "./api.ts";
import { adder, counted, exact, ownName, picker, watchPicker } from "./colors.ts";
import { HOOK, img, middle, pic } from "./look.ts";
import { by, keep, S, type Item } from "./state.ts";
import { $, attempt, calm, closeSheet, esc, ic, maybe, on, q, sheet, toast } from "./ui.ts";

type Box = [number, number, number, number];
interface Cleaned { garment: Item; box: Box | null; problem: string | null; alike: { id: string; name: string }[] }
interface Draft { name: string; type: Type | ""; subtype: string; colors: Color[]; warmth: number; dressiness: number; pattern: Pattern; styles: Style[]; rain: boolean }
/** The photo in hand: its bytes and how to show it before the server has it. */
let photo: { blob: Blob; url: string; ratio: number } | null = null;
/** The kind of garment that they came to add, from its empty place. */
let wanted: Type | "" = "";
/** `item` is the garment of the photo in hand. `target`: the garment in the closet that it is a new photo of; until the yes, its own photos stay as they are. */
let draft: Draft = blank(), item: Item | null = null, target: Item | null = null, box: Box | null = null, alike: Cleaned["alike"] = [];
function blank(): Draft { return { name: "", type: "", subtype: "", colors: [], warmth: 0, dressiness: 0, pattern: "plain", styles: [], rain: false }; }
const forget = () => { if (photo) URL.revokeObjectURL(photo.url); photo = null; };
/** A photo that was taken before and left is of something else. */
export function wantType(t: Type) { forget(); wanted = t; draft = blank(); item = null; target = null; }

// ----- the photo -----
const BIG = 2000;
/** Drawn again on the phone before it is sent: smaller, upright, and already without the place it was taken in. */
async function prepare(file: File): Promise<NonNullable<typeof photo>> {
  let blob: Blob = file, ratio = 3 / 4;
  try {
    const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, BIG / Math.max(b.width, b.height)), c = document.createElement("canvas");
    c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); ratio = c.width / c.height;
    c.getContext("2d")!.drawImage(b, 0, 0, c.width, c.height);
    b.close();
    blob = await new Promise<Blob>((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error("no picture"))), "image/jpeg", 0.9));
  } catch { /* this phone cannot draw it; the server opens it, or says why not */ }
  return { blob, url: URL.createObjectURL(blob), ratio };
}
/** Asks for a photo, from the camera or from the pictures. */
export function askPhoto(camera: boolean, then: () => void) {
  const p = $("pick") as HTMLInputElement;
  if (camera) p.setAttribute("capture", "environment"); else p.removeAttribute("capture");
  p.value = "";
  p.onchange = async () => { const f = p.files?.[0]; if (!f) return; forget(); photo = await prepare(f); then(); };
  p.click();
}

/** The photo that was just taken, for a page that sends it by itself. */
export const takenPhoto = () => photo?.blob ?? null;

export const addScreen = () => `<div class="pad"><header class="top"><div><h1>הוספת בגד</h1></div></header></div><div id="ad"></div>`;
export function drawAdd() {
  if (!maybe("ad")) return;
  $("ad").innerHTML = `<div class="cam">${photo ? `<div class="shot held"><img src="${photo.url}" alt=""></div><span class="hint">צולם</span>` : `<div class="empty"><svg viewBox="-23 0 96 62" aria-hidden="true">${HOOK.replace("var(--hook)", "#fff")}</svg><p>${wanted ? `<b>מוסיפים ${TYPES[wanted]}</b><br>` : ""}בגד אחד, על קולב או על משטח חלק, בלי אדם בתמונה</p></div>`}<div class="cor"><i></i><i></i><i></i><i></i></div></div>
  <div class="pad">${photo ? `<div class="panel"><button class="go" data-a="form">להמשיך לפרטים</button><button class="ghost" data-a="drop-photo">${ic("redo")}לצלם שוב</button></div>` : `<div class="ctl"><button class="side" data-a="gallery">${ic("image")}מהתמונות</button><button class="shut" data-a="camera" aria-label="לצלם"></button><span class="side"></span></div>`}</div>`;
}

// ----- the form -----
const chips = (f: keyof Draft, now: unknown, all: [string, string][]) => `<div class="wrap">${all.map(([v, n]) => `<button class="chip" data-a="draft" data-f="${f}" data-v="${v}" aria-pressed="${Array.isArray(now) ? now.includes(v) : now === v}">${esc(n)}</button>`).join("")}</div>`;
const scale = (f: "warmth" | "dressiness", lo: string, hi: string) => `<div class="scale"><small>${lo}</small>${[1, 2, 3, 4, 5].map((n) => `<button data-a="draft" data-f="${f}" data-v="${n}" aria-pressed="${draft[f] === n}" aria-label="${n} מתוך 5">${n}</button>`).join("")}<small>${hi}</small></div>`;
const suggested = () => (draft.type ? autoName({ type: draft.type, subtype: draft.subtype, colors: draft.colors }) : "");
const missing = () => ([[draft.type, "סוג"], [draft.colors.length, "צבע"], [draft.warmth, "חום"], [draft.dressiness, "אלגנטיות"]] as const).filter(([v]) => !v).map(([, n]) => n);
/** The types whose weather check asks about rain. */
const RAINED: Draft["type"][] = ["shoes", "outer"];
const formBody = () => `<div class="fhead"><span class="fp"><img src="${photo!.url}" alt=""></span><label>שם<input type="text" id="fn" maxlength="60" value="${esc(draft.name)}" placeholder="${esc(suggested()) || "יתמלא לפי הסוג והצבע"}" autocomplete="off"></label></div>
  <h3>סוג</h3>${chips("type", draft.type, Object.entries(TYPES))}${draft.type ? `<div class="subs">${chips("subtype", draft.subtype, Object.entries(SUBTYPES[draft.type]))}</div>` : ""}
  <h3>צבעים <span class="mut">${draft.colors.map((c) => (isExact(c) ? ownName(c) : colorName(c))).join(", ")}</span></h3><div class="cols">${[...COLOR_KEYS, ...exact(draft.colors)].map((c) => `<button data-a="draft" data-f="colors" data-v="${c}" style="--c:${paint(c)}" aria-label="${isExact(c) ? ownName(c) : COLORS[c][0]}" aria-pressed="${draft.colors.includes(c)}">${ic("check")}</button>`).join("")}<label class="own">${ic("plus")}${picker("draft", draft.colors)}</label></div>${adder("draft", draft.colors)}${counted(draft.colors)}
  <h3>חום</h3>${scale("warmth", "קליל", "חם")}<h3>אלגנטיות</h3>${scale("dressiness", "יומיומי", "חגיגי")}
  ${RAINED.includes(draft.type) ? `<h3>מתאים לגשם</h3>${chips("rain", String(draft.rain), [["true", "כן"], ["false", "לא"]])}` : ""}
  <h3>דוגמה</h3>${chips("pattern", draft.pattern, Object.entries(PATTERNS))}<h3>סגנון <span class="mut">לא חובה, ועוזר להתאמות</span></h3>${chips("styles", draft.styles, Object.entries(STYLES))}`;
const formFoot = () => { const m = missing(); return `<button class="go wide" data-a="save-new" ${m.length ? "disabled" : ""}>${m.length ? `חסר: ${m.join(", ")}` : `${ic("spark")}לשמור ולנקות את הרקע`}</button><p class="note">הניקוי נעשה בשרת שלך, ונשמר שם עותק מוקטן של התמונה.</p>`; };
const form = () => sheet("פרטי הבגד", `<div id="fb">${formBody()}</div><div id="ff">${formFoot()}</div>`, { tall: true });
function fill(f: keyof Draft, v: string) {
  if (f === "colors") { if (draft.colors.includes(v as Color)) draft.colors = draft.colors.filter((c) => c !== v); else if (draft.colors.length < 4) draft.colors = [...draft.colors, v as Color]; else return toast("עד ארבעה צבעים"); }
  else if (f === "styles") draft.styles = draft.styles.includes(v as Style) ? draft.styles.filter((s) => s !== v) : [...draft.styles, v as Style];
  else if (f === "warmth" || f === "dressiness") draft[f] = Number(v);
  else if (f === "subtype") draft.subtype = draft.subtype === v ? "" : v;
  else if (f === "rain") draft.rain = v === "true";
  else if (f === "type") { if (draft.type !== v) { draft.subtype = ""; draft.rain = false; } draft.type = v as Type; }
  else if (f === "pattern") draft.pattern = v as Pattern;
  const top = $("in").scrollTop;
  $("fb").innerHTML = formBody(); $("ff").innerHTML = formFoot(); $("in").scrollTop = top;
  q<HTMLElement>(`[data-f="${f}"][data-v="${CSS.escape(v)}"]`, $("fb"))?.focus({ preventScroll: true });
}

// ----- the background comes off -----
async function saveNew(button: HTMLButtonElement) {
  if (missing().length || !photo) return;
  const made = await attempt(() => api<Item>("POST", "/garments", draft), { button });
  if (!made) return;
  keep(made); item = made;
  closeSheet();
  await clean();
}
const HANGS = (t: Type) => t !== "shoes" && t !== "hat" && t !== "bag";
/** Sends the photo in hand for the garment in hand, and shows what comes back. */
async function clean() {
  if (!photo || !item) return;
  $("ad").innerHTML = `<div class="cam work" id="wk"><svg class="hk2" viewBox="-20 0 90 62" preserveAspectRatio="xMidYMin meet">${HANGS(item.type) ? HOOK : ""}</svg><div class="res" id="rs"></div><img class="full" src="${photo.url}" alt="" id="rw"><canvas id="cv"></canvas><div class="sweep wait-sweep" id="sw"></div><span class="hint" id="ht" role="status">מנקה את הרקע…</span></div><div class="pad later" id="lt"></div>`;
  const mine = item.id, left = () => item?.id !== mine, r = await attempt(() => api<Cleaned>("PUT", `/garments/${mine}/photo`, photo!.blob).catch((e: unknown) => { if (left()) return null; throw e; }));
  if (!r) { if (left()) return; if (maybe("wk")) failed("התמונה לא נשלחה"); return; }
  // They left meanwhile. A garment that waits in the closet gets its picture there; a copy that was only for a new photo is gone.
  if (left()) { if (by(mine)) { keep(r.garment); changed(); } return; }
  keep(r.garment); changed();
  item = r.garment; box = r.box; alike = r.alike;
  if (!maybe("wk")) return; // they went to another screen; it waits in the closet
  if (!r.garment.clean || !r.box) return failed(r.problem ?? "הרקע לא ירד");
  await dissolve(r.garment.clean.url, r.box);
}
function failed(why: string) {
  $("sw").classList.remove("wait-sweep"); $("wk").classList.add("ready", "orig"); $("ht").textContent = "הרקע נשאר";
  panel(`<p class="card">${esc(why)}</p><button class="go" data-a="clean-again">${ic("spark")}לנסות שוב</button>${item?.photo ? `<button class="ghost" data-a="approve">להכניס לארון עם הרקע</button>` : ""}<button class="ghost" data-a="retake">${ic("redo")}לצלם שוב</button>`);
}
const panel = (html: string) => { const l = maybe("lt"); if (!l) return; l.innerHTML = `<div class="panel">${html}</div>`; l.classList.add("on"); };
const yesPanel = () => panel(`<button class="go" data-a="approve">${ic("check")}לאשר ולהכניס לארון</button><div class="trio"><button data-a="fix">${ic("crop")}תיקון</button><button data-a="retake">${ic("redo")}לצלם שוב</button><button data-a="toggle-original" id="og">${ic("image")}המקור</button></div>`);
const loaded = (url: string) => new Promise<HTMLImageElement | null>((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = url; });

/** The real photo stays in place, its background breaks into pieces behind a sweep of light, and what is left moves to its hanger. */
async function dissolve(url: string, at: Box) {
  const wk = $("wk"), cv = $("cv") as HTMLCanvasElement, rs = $("rs"), [bg, g] = await Promise.all([loaded(photo!.url), loaded(url)]), { width: W, height: H } = wk.getBoundingClientRect();
  if (!wk.isConnected) return;
  rs.innerHTML = `<img src="${esc(url)}" alt="${esc(item!.name)}" id="ri">`;
  const done = () => { if (!wk.isConnected) return; wk.classList.add("ready"); rs.style.cssText = ""; cv.remove(); $("ht").textContent = "הרקע ירד"; setTimeout(yesPanel, calm() ? 0 : 500); };
  $("sw").classList.remove("wait-sweep");
  const c = calm() ? null : cv.getContext("2d");
  if (!c || !bg || !g) return done();
  const k = Math.max(W / bg.width, H / bg.height), w = bg.width * k, h = bg.height * k, x0 = (W - w) / 2, y0 = (H - h) / 2, r = [x0 + at[0] * w, y0 + at[1] * h, at[2] * w, at[3] * h] as const;
  rs.style.cssText = `left:${r[0]}px;top:${r[1]}px;width:${r[2]}px;height:${r[3]}px`;
  const dpr = Math.min(2, devicePixelRatio || 1), base = document.createElement("canvas"), b = base.getContext("2d")!;
  cv.width = base.width = W * dpr; cv.height = base.height = H * dpr;
  c.scale(dpr, dpr); b.scale(dpr, dpr);
  b.drawImage(bg, x0, y0, w, h);
  b.globalCompositeOperation = "destination-out";
  b.drawImage(g, ...r);
  wk.classList.add("cutting");
  const N = 24, size = W / N, rows = Math.ceil(H / size), cells = Array.from({ length: N * rows }, (_, i) => { const x = i % N, y = Math.floor(i / N), luck = ((x * 73 + y * 151) % 97) / 97; return { x, y, at: 300 + (y / rows) * 950 + luck * 260, lean: ((x - N / 2) / N) * 2.2 + luck - 0.5 }; });
  const sweep = $("sw"), start = performance.now();
  const frame = (now: number) => {
    if (!cv.isConnected) return;
    const t = now - start;
    let alive = false;
    c.clearRect(0, 0, W, H);
    for (const p of cells) {
      const d = (t - p.at) / 620, px = p.x * size, py = p.y * size;
      if (d >= 1) continue;
      alive = true;
      if (d <= 0) { c.drawImage(base, px * dpr, py * dpr, size * dpr, size * dpr, px, py, size + 0.6, size + 0.6); continue; }
      const e = d * d, z = size * (1 - d * 0.7);
      c.save(); c.globalAlpha = 1 - d; c.translate(px + size / 2 + p.lean * 90 * e, py + size / 2 - 120 * e - 20 * d); c.rotate(p.lean * d * 2);
      c.drawImage(base, px * dpr, py * dpr, size * dpr, size * dpr, -z / 2, -z / 2, z, z); c.restore();
    }
    const s = (t - 300) / 950;
    sweep.style.opacity = s > -0.1 && s < 1.1 ? "1" : "0"; sweep.style.transform = `translateY(${s * H - 88}px)`;
    if (alive) requestAnimationFrame(frame); else done();
  };
  requestAnimationFrame(frame);
}

// ----- a yes, and the question before it -----
/** A garment that waited in the closet for its yes. It is asked about like one that was just photographed. */
export async function approve(g: Item) { const r = await attempt(() => api<Cleaned["alike"]>("GET", `/garments/${g.id}/alike`)); if (!r) return; item = g; target = null; alike = r; if (alike.length) same(); else await yes(null); }
function same() {
  const o = by(alike[0]!.id);
  if (!o || !item) return void yes(null);
  sheet("זה אותו בגד?", `<p class="note">הבגד שצילמת דומה לאחד שכבר בארון. שום דבר לא מתמזג לבד.</p><div class="two"><div class="opt still"><span class="im">${pic(item)}</span><b>הצילום החדש</b></div><div class="opt still"><span class="im">${pic(o)}</span><b>${esc(o.name)}</b></div></div><button class="go wide" data-a="same-garment">אותו בגד, להחליף תמונה</button><button class="ghost wide" data-a="another-garment">בגד אחר, להוסיף</button>`);
}
async function yes(into: string | null) {
  if (!item) return;
  const mine = item, from = maybe("ri")?.getBoundingClientRect();
  const r = await attempt(() => (into ? api<Item>("POST", `/garments/${mine.id}/merge`, { into }) : api<Item>("PATCH", `/garments/${mine.id}`, { state: "in" })), { button: q<HTMLButtonElement>('[data-a="approve"]') });
  if (!r) return;
  if (into) S.c.garments = S.c.garments.filter((x) => x.id !== mine.id);
  keep(r);
  if (from && item?.id === mine.id) fly(from);
  changed();
  if (item?.id !== mine.id) return void toast(into ? "התמונה הוחלפה" : "הבגד בארון"); // they already went on to another one
  item = null; target = null; draft = blank(); wanted = ""; forget();
  if (!maybe("ad")) return void toast("הבגד בארון");
  setTimeout(() => { if (maybe("ad") && !item) $("ad").innerHTML = `<div class="card pad-out"><h2>${into ? "התמונה הוחלפה" : "הבגד בארון"}</h2><div class="rows"><button class="row" data-a="garment" data-id="${r.id}"><span class="th">${pic(r)}</span><span class="nm"><b>${esc(r.name)}</b><small>${TYPES[r.type]}</small></span>${ic("left")}</button></div></div><div class="two pad"><button class="go" data-a="tab" data-v="closet">לארון</button><button class="ghost" data-a="another">עוד בגד</button></div>`; }, from && !calm() ? 560 : 0);
}
function fly(from: DOMRect) {
  const to = q('nav [data-v="closet"]'), ri = maybe("ri") as HTMLImageElement | null;
  if (calm() || !to || !ri || !ri.animate) return;
  const f = ri.cloneNode() as HTMLImageElement, end = to.getBoundingClientRect(), dx = middle(to) - (from.left + from.width / 2), dy = end.top + 14 - (from.top + from.height / 2);
  f.removeAttribute("id"); f.className = "fly";
  f.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
  document.body.append(f); ri.style.visibility = "hidden";
  f.animate([{ transform: "none" }, { transform: `translate(${dx * 0.3}px,-60px) scale(.8) rotate(-6deg)`, offset: 0.35 }, { transform: `translate(${dx}px,${dy}px) scale(.08) rotate(16deg)`, opacity: 0.6 }], { duration: 720, easing: "cubic-bezier(.5,0,.3,1)" }).onfinish = () => { f.remove(); const i = q(".ic", to); i?.classList.add("bump"); setTimeout(() => i?.classList.remove("bump"), 520); };
}

// ----- straightening and cropping -----
let edge = { l: 0, t: 0, r: 100, b: 100, turn: 0, cut: false };
const startEdge = () => { const [x, y, w, h] = (box ?? [0, 0, 1, 1]).map((v) => v * 100) as Box; return { l: Math.max(0, x - 1), t: Math.max(0, y - 1), r: Math.min(100, x + w + 1), b: Math.min(100, y + h + 1), turn: 0, cut: false }; };
function fixSheet() {
  if (!item?.original) return;
  edge = startEdge();
  sheet("תיקון החיתוך", `<div class="crop" id="cr" style="aspect-ratio:${item.original.width / item.original.height}">${img(item.original)}<div class="cbox" id="cb">${["lt", "rt", "lb", "rb"].map((c, i) => `<b data-c="${c}" tabindex="0" role="slider" aria-label="${["פינה שמאלית עליונה", "פינה ימנית עליונה", "פינה שמאלית תחתונה", "פינה ימנית תחתונה"][i]}, מזיזים עם החצים" aria-valuemin="0" aria-valuemax="100"></b>`).join("")}</div></div><label>יישור<input class="rg" type="range" id="rr" min="-20" max="20" value="0"></label><p class="note">גוררים את הפינות כדי לחתוך, ואת הסרגל כדי ליישר. מה שמחוץ למסגרת יורד.</p><div class="two"><button class="ghost" data-a="fix-reset">לאפס</button><button class="go" data-a="fix-save">לשמור</button></div>`);
  ($("rr") as HTMLInputElement).oninput = (e) => { edge.turn = Number((e.target as HTMLInputElement).value); drawEdge(); };
  const cb = $("cb"), hold = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const corner = (c: string, o: typeof edge, dx: number, dy: number) => { if (c[0] === "l") edge.l = hold(o.l + dx, 0, o.r - 15); else edge.r = hold(o.r + dx, o.l + 15, 100); if (c[1] === "t") edge.t = hold(o.t + dy, 0, o.b - 15); else edge.b = hold(o.b + dy, o.t + 15, 100); };
  cb.onkeydown = (e) => {
    const c = (e.target as HTMLElement).dataset.c, by = ({ ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] } as Record<string, [number, number]>)[e.key];
    if (!c || !by) return;
    e.preventDefault();
    corner(c, { ...edge }, ...by); edge.cut = true; drawEdge();
  };
  let d: { c: string; x: number; y: number; o: typeof edge } | null = null;
  cb.onpointerdown = (e) => { d = { c: (e.target as HTMLElement).dataset.c ?? "m", x: e.clientX, y: e.clientY, o: { ...edge } }; cb.setPointerCapture(e.pointerId); };
  cb.onpointermove = (e) => {
    if (!d) return;
    const r = $("cr").getBoundingClientRect(), dx = ((e.clientX - d.x) / r.width) * 100, dy = ((e.clientY - d.y) / r.height) * 100, { o } = d;
    if (d.c === "m") { const mx = hold(dx, -o.l, 100 - o.r), my = hold(dy, -o.t, 100 - o.b); Object.assign(edge, { l: o.l + mx, r: o.r + mx, t: o.t + my, b: o.b + my }); }
    else corner(d.c, o, dx, dy);
    edge.cut = true; drawEdge();
  };
  cb.onpointerup = cb.onpointercancel = () => { d = null; };
  drawEdge();
}
function drawEdge() {
  $("cb").style.cssText = `left:${edge.l}%;top:${edge.t}%;width:${edge.r - edge.l}%;height:${edge.b - edge.t}%`;
  for (const x of $("cb").querySelectorAll<HTMLElement>("b")) {
    const across = Math.round(x.dataset.c![0] === "l" ? edge.l : edge.r), down = Math.round(x.dataset.c![1] === "t" ? edge.t : edge.b);
    x.setAttribute("aria-valuenow", String(across)); x.setAttribute("aria-valuetext", `${across}% משמאל, ${down}% מלמעלה`);
    x.style.cssText = `${x.dataset.c![0] === "l" ? "left:0" : "left:100%"};${x.dataset.c![1] === "t" ? "top:0" : "top:100%"}`;
  }
  q<HTMLElement>("#cr>img")!.style.transform = `rotate(${edge.turn}deg)`;
}
async function saveFix(button: HTMLButtonElement) {
  if (!item) return;
  const mine = item, e = edge, crop = e.cut ? { crop: [e.l / 100, e.t / 100, (e.r - e.l) / 100, (e.b - e.t) / 100] } : {};
  const r = await attempt(() => api<{ garment: Item; box: Box }>("POST", `/garments/${mine.id}/photo/fix`, { ...(e.turn ? { turn: e.turn } : {}), ...crop }), { button });
  if (!r) return;
  keep(r.garment);
  if (item?.id !== mine.id) return;
  item = r.garment;
  closeSheet();
  if (maybe("rs")) { $("rs").innerHTML = `<img src="${esc(r.garment.clean!.url)}" alt="" id="ri">`; $("wk").classList.remove("orig"); $("wk").classList.add("ready"); $("ht").textContent = "הרקע ירד"; yesPanel(); }
  toast("התיקון נשמר. המקור נשאר");
}
async function toggleOriginal(b: HTMLElement) {
  if (!item) return;
  const mine = item.id, show = item.photo?.kind === "original" ? "clean" : "original", r = await attempt(() => api<Item>("PATCH", `/garments/${mine}/photo`, { show }));
  if (!r) return;
  keep(r);
  if (item?.id !== mine) return;
  item = r;
  const whole = show === "original";
  $("wk").classList.toggle("orig", whole); $("ht").textContent = whole ? "יישמר עם הרקע" : "הרקע ירד"; b.innerHTML = ic(whole ? "spark" : "image") + (whole ? "הנקייה" : "המקור");
}

/** A garment that has no photo yet, or should have another one. */
export function photoFor(g: Item, go: () => void) {
  askPhoto(false, async () => {
    if (g.state === "waiting") { item = g; target = null; }
    else {
      const { name, type, subtype, colors, pattern, warmth, dressiness, styles, rain, cut, note } = g;
      const copy = await attempt(() => api<Item>("POST", "/garments", { name, type, subtype, colors, pattern, warmth, dressiness, styles, rain, cut, note }));
      if (!copy) return forget();
      item = copy; target = g;
    }
    go();
    await clean();
  });
}
/** Whether a photo is being cleaned here, or waits for a yes. */
export const isWorking = () => !!maybe("wk");
export function leaveAdd() {
  wanted = "";
  if (!isWorking()) return;
  // A new photo that nobody said yes to: the garment keeps the one it had.
  if (target && item) { const { id } = item; S.c.garments = S.c.garments.filter((x) => x.id !== id); void api("DELETE", `/garments/${id}`).catch(() => undefined); }
  forget(); item = null; target = null; draft = blank();
}

let changed: () => void = () => {};
export function watchAdd(o: { changed: () => void }) {
  ({ changed } = o);
  const fresh = () => { draft = { ...blank(), type: wanted }; item = null; target = null; drawAdd(); form(); };
  on({
    camera: () => askPhoto(true, fresh), gallery: () => askPhoto(false, fresh), form, draft: (_b, d) => fill(d.f as keyof Draft, d.v!), "save-new": (b) => saveNew(b as HTMLButtonElement),
    "drop-photo": () => { forget(); drawAdd(); }, "clean-again": () => clean(), retake: () => askPhoto(true, () => void clean()), fix: fixSheet, "fix-reset": () => { edge = startEdge(); ($("rr") as HTMLInputElement).value = "0"; drawEdge(); }, "fix-save": (b) => saveFix(b as HTMLButtonElement), "toggle-original": toggleOriginal,
    approve: () => (target ? yes(target.id) : alike.length ? same() : yes(null)), "same-garment": () => { const o = alike[0]!.id; closeSheet(); return yes(o); }, "another-garment": () => { alike = []; closeSheet(); return yes(null); }, another: () => { forget(); drawAdd(); },
  });
  watchPicker($("in"), "draft", (c) => { if (maybe("fb") && !draft.colors.includes(c)) fill("colors", c); });
  $("in").addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.id === "fn") draft.name = t.value; });
}
