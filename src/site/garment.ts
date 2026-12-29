// One garment: its photo, where it is, and every detail, changed by a press.
import { put } from "../core/match.ts";
import { paint } from "../core/color.ts";
import { COLOR_KEYS, COLORS, CUTS, PATTERNS, STATES, STYLES, SUBTYPES, TYPES, type Color, type Garment, type Outfit, type Style } from "../core/words.ts";
import { api, ApiError } from "./api.ts";
import { adder, counted, exact, MOST, ownName, picker, swatches, watchPicker } from "./colors.ts";
import { img } from "./look.ts";
import { ago, by, guest, inLine, keep, S, type Item } from "./state.ts";
import { $, attempt, calm, closeSheet, esc, ic, maybe, on, q, qa, redrawn, sheet, toast } from "./ui.ts";

let id = "", openField = "", compare = false, back: (() => void) | null = null, changed: () => void = () => {}, showChoice: (o: Outfit, g: Item) => void = () => {}, takePhoto: (g: Item) => void = () => {}, approve: (g: Item) => void = () => {};
const g = () => by(id)!;

const pips = (n: number) => `<span class="pips" role="img" aria-label="${n} מתוך 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`;
const chips = (field: string, now: unknown, all: [string, string][], color = false) => `<div class="wrap">${all.map(([v, name]) => `<button class="chip" data-a="set" data-f="${field}" data-v="${v}" aria-pressed="${Array.isArray(now) ? now.includes(v) : String(now) === v}">${color ? `<i style="--c:${paint(v as Color)}"></i>` : ""}${esc(name)}</button>`).join("")}${color ? `<label class="chip own"><i></i>מותאם${picker("garment", now as Color[])}</label>` : ""}</div>${color ? adder("garment", now as Color[]) + counted(now as Color[]) : ""}`;
const five: [string, string][] = [1, 2, 3, 4, 5].map((n) => [String(n), String(n)]);
const text = (field: "name" | "note", v: string, label: string, max: number, hint = "") => `<input type="text" data-in="${field}" value="${esc(v)}" aria-label="${label}" maxlength="${max}" placeholder="${hint}">`;
/** Each detail: its key, its name, how it reads, and how it is changed. */
function details(x: Item): [string, string, string, string][] {
  const none = '<span class="mut">לא נכתב</span>';
  return [
    ["name", "שם", esc(x.name), text("name", x.name, "שם", 60)],
    ["type", "סוג", esc(TYPES[x.type]), chips("type", x.type, Object.entries(TYPES))],
    ["subtype", "איזה", esc(SUBTYPES[x.type][x.subtype] ?? "") || none, chips("subtype", x.subtype, Object.entries(SUBTYPES[x.type]))],
    ["colors", "צבעים", swatches(x.colors), chips("colors", x.colors, [...COLOR_KEYS.map((c): [string, string] => [c, COLORS[c][0]]), ...exact(x.colors).map((c): [string, string] => [c, ownName(c)])], true)],
    ["pattern", "דוגמה", PATTERNS[x.pattern], chips("pattern", x.pattern, Object.entries(PATTERNS))],
    ["warmth", "חום", pips(x.warmth), chips("warmth", x.warmth, five)],
    ["dressiness", "אלגנטיות", pips(x.dressiness), chips("dressiness", x.dressiness, five)],
    ["styles", "סגנונות", x.styles.map((s) => STYLES[s]).join(", ") || none, chips("styles", x.styles, Object.entries(STYLES))],
    ["cut", "גזרה", x.cut ? CUTS[x.cut] : none, chips("cut", x.cut, Object.entries(CUTS))],
    // Asked only where the weather looks at it, as in the form.
    ...(x.type === "shoes" || x.type === "outer" ? [["rain", "מתאים לגשם", x.rain ? "כן" : "לא", chips("rain", x.rain, [["true", "כן"], ["false", "לא"]])] as [string, string, string, string]] : []),
    ...(guest() ? [] : [["note", "הערה", esc(x.note) || none, text("note", x.note, "הערה", 200, "למשל: קצת קצר")] as [string, string, string, string]]),
  ];
}
const row = ([k, name, value, edit]: [string, string, string, string]) => (guest() ? `<div class="row"><span class="nm">${name}</span><span class="fv">${value}</span></div>`
  : `<div data-field="${k}"><button class="row" data-a="open-field" data-f="${k}" aria-expanded="${openField === k}"><span class="nm">${name}</span><span class="fv">${value}</span>${ic("left", "tw")}</button><div class="xp${openField === k ? " on" : ""}" ${openField === k ? "" : "inert"}><div>${edit}</div></div></div>`);
const picture = (x: Item) => (!x.photo ? `<div class="im"><span class="nopic">${ic("hanger")}</span></div>`
  : compare && x.original && x.clean ? `<div class="ba"><div class="fr" style="--p:50%"><span class="after">${img(x.clean)}</span><span class="before">${img(x.original)}</span><input type="range" min="0" max="100" value="50" aria-label="לפני ואחרי" dir="ltr"><u></u><span class="lbl" style="left:12px">לפני</span><span class="lbl" style="right:12px">אחרי</span></div></div>`
    : `<button class="im" id="hi" data-a="sway" aria-label="${esc(x.name)}">${img(x.photo, x.name)}</button>`);
const inSet = (x: Item) => S.c.choice[x.type] === x.id;

export function garmentSheet(which: string, from: (() => void) | null = null) {
  const x = by(which);
  if (!x) return;
  id = which; openField = ""; compare = false; back = from;
  const photoTabs = x.original && x.clean && !guest() ? `<div class="seg" role="group" aria-label="תמונה"><button data-a="show-photo" data-v="clean" aria-pressed="${x.photo?.kind === "clean"}">נקייה</button><button data-a="show-photo" data-v="original" aria-pressed="${x.photo?.kind === "original"}">המקור</button><button data-a="show-photo" data-v="both" aria-pressed="false">לפני ואחרי</button></div>` : "";
  const waiting = `<div class="wait"><b>${x.photo ? "הבגד מחכה לאישור שלך" : "לבגד הזה עוד אין תמונה"}</b>${x.photo ? `<button class="go wide" data-a="approve-waiting">${ic("check")}לאשר ולהכניס לארון</button>` : ""}<button class="ghost wide tilebg" data-a="new-photo">${ic("image")}${x.photo ? "לצלם שוב" : "לצלם או לבחור תמונה"}</button></div>`;
  const inUse = `<div class="seg" role="group" aria-label="מצב">${(["in", "wash", "out"] as const).map((k) => `<button data-a="state" data-v="${k}" aria-pressed="${x.state === k}">${STATES[k]}</button>`).join("")}</div><button class="go wide" data-a="into-set" id="into"></button>`;
  sheet(x.name, `<div class="hero" id="hero">${picture(x)}</div>${photoTabs}${guest() ? "" : x.state === "waiting" ? waiting : inUse}
  ${guest() || x.state === "waiting" ? "" : `<p class="note">${ago(x.daysSinceWorn)}</p>`}<h3>פרטים</h3><div class="rows">${details(x).map(row).join("")}</div>
  ${guest() ? "" : `<div id="dl">${deleteLine}</div>`}`, { tall: true, back });
  into();
}
const deleteLine = `<div class="two">${`<button class="txt" data-a="new-photo">להחליף תמונה</button>`}<button class="txt danger" data-a="delete">למחוק מהארון</button></div>`;
function into() { const b = maybe("into") as HTMLButtonElement | null; if (!b) return; const x = g(), there = inSet(x); b.disabled = there || x.state !== "in"; b.innerHTML = there ? `${ic("check")}בסט של היום` : "לשים בסט של היום"; }
/** Draws the values again without closing what is open. */
function redraw() {
  const x = g();
  $("st").textContent = x.name;
  redrawn(() => {
    for (const [k, , value, edit] of details(x)) {
      const el = q(`[data-field="${k}"]`);
      if (!el) continue;
      q(".fv", el)!.innerHTML = value;
      if (k !== "name" && k !== "note") q(".xp>div", el)!.innerHTML = edit;
    }
  });
  for (const b of qa('[data-a="state"]')) b.setAttribute("aria-pressed", String(b.dataset.v === x.state));
  into();
}
/** One line of changes for each garment. */
const lines = new Map<string, ReturnType<typeof inLine<Item>>>();
/** It was deleted from another phone: here it goes too. */
function gone(which: string) {
  S.c.garments = S.c.garments.filter((y) => y.id !== which);
  for (const t of Object.keys(S.c.choice) as (keyof Outfit)[]) if (S.c.choice[t] === which) delete S.c.choice[t];
  for (const h of S.c.history) for (const t of Object.keys(h.outfit) as (keyof Outfit)[]) if (h.outfit[t] === which) delete h.outfit[t];
  if (id === which && maybe("dl")) closeSheet();
  changed();
}
const missing = (e: unknown, which: string) => { if (e instanceof ApiError && e.status === 404) gone(which); throw e; };
/** Shows the change at once and writes it; a refusal brings back what the server has. */
function change(set: Partial<Garment>) {
  const mine = id, before = { ...g() }, place = S.c.choice[before.type] === mine ? before.type : null;
  if (!lines.has(mine)) lines.set(mine, inLine<Item>((now) => { if (!by(mine)) return; keep(now); if (id === mine && maybe("dl")) redraw(); changed(); }));
  Object.assign(g(), set);
  // As the server does it: a new type has no subtype yet, and leaves the set; so does a garment that left the closet.
  if (set.type && set.type !== before.type) { g().subtype = ""; if (S.c.choice[before.type] === mine) delete S.c.choice[before.type]; }
  if (set.state === "out" && inSet(g())) delete S.c.choice[g().type];
  redraw(); changed();
  void lines.get(mine)!.send(before, () => api<Item>("PATCH", `/garments/${mine}`, set).catch((e: unknown) => missing(e, mine))).then((taken) => {
    // Refused: the garment is as it was, and so is its place in the set, unless something else was put there.
    if (taken || !place || !by(mine) || S.c.choice[place] || by(mine)!.type !== place || by(mine)!.state === "out") return;
    S.c.choice[place] = mine; into(); changed();
  });
}
function press(field: string, v: string) {
  const x = g();
  if (field === "colors" || field === "styles") {
    const now = x[field] as string[], next = now.includes(v) ? now.filter((y) => y !== v) : [...now, v];
    if (field === "colors" && !next.length) return toast("צריך להשאיר צבע אחד לפחות");
    if (field === "colors" && next.length > MOST) return toast("עד ארבעה צבעים");
    return change(field === "colors" ? { colors: next as Color[] } : { styles: next as Style[] });
  }
  if (field === "warmth" || field === "dressiness") return change({ [field]: Number(v) });
  if (field === "rain") return change({ rain: v === "true" });
  const cur = String(x[field as "cut"]);
  return change({ [field]: (field === "cut" || field === "subtype") && cur === v ? "" : v });
}

export function watchGarment(o: { changed: () => void; showChoice: (o: Outfit, g: Item) => void; takePhoto: (g: Item) => void; approve: (g: Item) => void; from: Record<string, () => void> }) {
  ({ changed, showChoice, takePhoto, approve } = o);
  on({
    garment: (_b, d) => garmentSheet(d.id!, d.from ? o.from[d.from] : null),
    sway: (b) => { if (calm()) return; b.classList.remove("sway"); void b.offsetWidth; b.classList.add("sway"); },
    "open-field": (_b, d) => { openField = openField === d.f ? "" : d.f!; for (const f of qa("[data-field]")) { const isOn = f.dataset.field === openField, x = q(".xp", f)!; q(".row", f)!.setAttribute("aria-expanded", String(isOn)); x.classList.toggle("on", isOn); x.inert = !isOn; } },
    set: (_b, d) => press(d.f!, d.v!),
    state: (_b, d) => change({ state: d.v as Garment["state"] }),
    "show-photo": async (b, d) => {
      if (d.v !== "both" && g().photo?.kind !== d.v) { const r = await attempt(() => api<Item>("PATCH", `/garments/${id}/photo`, { show: d.v })); if (!r) return; keep(r); changed(); }
      compare = d.v === "both";
      for (const x of qa('[data-a="show-photo"]')) x.setAttribute("aria-pressed", String(x === b));
      $("hero").innerHTML = picture(g());
      const r = q<HTMLInputElement>(".ba input");
      if (r) r.oninput = () => (r.parentNode as HTMLElement).style.setProperty("--p", `${r.value}%`);
    },
    "into-set": () => { const x = g(); closeSheet(); showChoice(put(S.c.choice, x.type, x.id), x); },
    "new-photo": () => { const x = g(); closeSheet(); takePhoto(x); },
    "approve-waiting": () => { const x = g(); closeSheet(); approve(x); },
    delete: () => { $("dl").innerHTML = `<div class="wait"><b>למחוק את ${esc(g().name)}?</b><p class="note">גם התמונות יימחקו, והבגד יירד מהימים שבהם נלבש. אין ביטול. בגיבויים של השרת הם נשארים עד שהגיבויים מתחלפים, בדרך כלל 14 ימים.</p><div class="two"><button class="ghost tilebg" data-a="delete-no">להשאיר</button><button class="ghost danger tilebg" data-a="delete-yes">למחוק</button></div></div>`; $("dl").scrollIntoView({ block: "end", behavior: calm() ? "auto" : "smooth" }); q('[data-a="delete-no"]')?.focus({ preventScroll: true }); },
    "delete-no": () => { $("dl").innerHTML = deleteLine; q('[data-a="delete"]')?.focus({ preventScroll: true }); },
    "delete-yes": async (b) => {
      const x = g(), done = await attempt(() => api("DELETE", `/garments/${x.id}`).catch((e: unknown) => { if (e instanceof ApiError && e.status === 404) return true; throw e; }), { button: b as HTMLButtonElement });
      if (!done) return;
      gone(x.id);
      toast(`${x.name}: נמחק מהארון`);
    },
  });
  watchPicker($("in"), "garment", (c) => { if (by(id) && !g().colors.includes(c)) press("colors", c); });
  $("in").addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement, f = t.dataset.in as "name" | "note" | undefined;
    if (!f || !by(id)) return;
    const v = t.value.trim();
    if (f === "name" && !v) { t.value = g().name; return; }
    if (v !== g()[f]) void change({ [f]: v });
  });
}
