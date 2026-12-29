// The first screen: the one set that is chosen now. Pressing a garment changes only it; "I wore this" keeps the day.
import { colorRelation, dayNote, draw, garmentsOf, isHot, isRainy, isWhole, match, needsLayer, notesOf, put, setOk, stops, whyNot, whySet, type Tag } from "../core/match.ts";
import { paint } from "../core/color.ts";
import { FEELS, sameOutfit, SLOTS, type Feel, type Outfit, type Type } from "../core/words.ts";
import { api } from "./api.ts";
import { swatches } from "./colors.ts";
import { look, pic, swing } from "./look.ts";
import { ago, by, day, guest, inLine, isOld, load, noted, rules, S, tags, typeName, wearing, type Item } from "./state.ts";
import { $, attempt, calm, closeSheet, esc, ic, maybe, on, q, redrawn, sheet, toast } from "./ui.ts";

const hello = () => { const h = new Date().getHours(); return h < 5 ? "לילה טוב" : h < 12 ? "בוקר טוב" : h < 18 ? "צהריים טובים" : "ערב טוב"; };
const wornToday = () => { const h = S.c.history[0]; return !!h && h.date === S.c.today && sameOutfit(h.outfit, S.c.choice); };
const FEEL_NAMES: Record<Feel, string> = { cold: "קר", mild: "נעים", hot: "חם" };
const range = (min: number, max: number) => `<bdi dir="ltr">${min}°–${max}°</bdi>`;
const pill = () => { const w = S.c.weather; return w ? `${ic("pin")}<span>${esc(w.city)} ${range(w.min, w.max)}</span>` : `${ic("sun")}<span>${S.feel ? `אמרת: ${FEEL_NAMES[S.feel]}` : "אין תחזית כרגע"}</span>`; };

export function todayScreen(): string {
  const head = `<header class="top"><div><p class="mut sm">${new Date(`${S.c.today}T12:00:00`).toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long" })}</p><h1>${guest() ? `הארון של ${esc(S.c.owner)}` : hello()}</h1></div><button class="round" data-a="tab" data-v="settings" aria-label="הגדרות">${ic("gear")}</button></header>`;
  if (!guest() && !S.c.garments.some((g) => g.state !== "waiting")) return `<div class="pad">${head}<section class="card start"><h2>הארון עוד ריק</h2><p class="mut">מתחילים מכמה בגדים שלובשים הרבה: חולצה, מכנסיים ונעליים כבר עושים סט.</p><button class="go wide" data-a="tab" data-v="add">${ic("plus")}לצלם בגד ראשון</button></section></div>`;
  return `<div class="pad">${head}${guest() ? "" : `<div class="pills"><button class="pill" data-a="weather" id="wx">${pill()}</button><button class="pill" data-a="draw" data-v="first" id="dr">${ic("dice")}<span>להגריל סט</span></button></div>`}</div><section id="stage" aria-label="הסט שנבחר"></section>${guest() ? "" : `<div class="pad" id="dn" role="status"></div><p class="sr" id="wl" role="status"></p>`}`;
}
export function drawStage(o: { calmly?: boolean } = {}) {
  const st = maybe("stage");
  if (!st) return;
  const empty = !wearing(S.c.choice).length, none = !guest() && empty && !S.c.garments.some((g) => g.state === "in");
  st.innerHTML = `<div class="stage"><div class="rail"></div><div class="slide${o.calmly ? "" : " in"}" id="sl">${guest() && empty ? '<div class="nofit"><h2>עוד לא נבחר סט</h2></div>' : none ? '<div class="nofit"><h2>אין עכשיו בגדים בארון</h2><p class="mut">הם בכביסה, או מחכים לאישור.</p><button class="ghost" data-a="tab" data-v="closet">לארון</button></div>' : look(S.c.choice, !guest())}</div></div>
  <div class="pad">${guest() ? "" : `<p class="fit" id="ft">${none ? "" : empty ? "לחיצה על פלוס בוחרת בגד" : "לחיצה על בגד מחליפה רק אותו"}</p><p class="wn" id="wn"></p><div class="acts"><button class="round" data-a="about-set" aria-label="הסט של היום">${ic("info")}</button><button class="go" id="wear" data-a="wear"></button><button class="round" data-a="history" aria-label="מה נלבש לאחרונה">${ic("clock")}</button></div>`}</div>`;
  swing(q(".stage", st)!);
  drawWear(); tellDraw();
}
function drawWear() {
  const b = maybe("wear") as HTMLButtonElement | null;
  if (!b) return;
  const done = wornToday(), ok = isWhole(S.c.choice);
  b.disabled = !ok || turning; // clothes that only pass by are not what they wear
  b.classList.toggle("done", done); b.setAttribute("aria-pressed", String(done));
  b.innerHTML = done ? `${ic("check")}נשמר בהיסטוריה` : ok ? "לבשתי את זה" : "הסט עוד לא שלם";
}

// ----- changing one garment -----
const choices = inLine<Outfit>((now) => { if (!sameOutfit(now, S.c.choice)) { S.c.choice = now; drawStage({ calmly: true }); } });
/** Ends when the last change of the set was answered. */
let taken: Promise<unknown> = Promise.resolve();
/** Shows a new choice at once and sends only what changed in it, so what an agent or another phone changed beside it stays. `whole`: a set that belongs together, sent as it is. */
export function choose(next: Outfit, fresh?: Type, whole = false) {
  const before = S.c.choice, set = Object.fromEntries(SLOTS.filter((s) => before[s] !== next[s]).map((s) => [s, next[s] ?? null]));
  S.c.choice = next;
  const sl = maybe("sl");
  if (sl) redrawn(() => { sl.classList.remove("in"); sl.innerHTML = look(next, true); if (fresh) q(`.g[data-s="${fresh}"]`, sl)?.classList.add("fresh"); drawWear(); });
  tellDraw();
  taken = choices.send(before, () => (whole ? api<Outfit>("PUT", "/choice", next) : api<Outfit>("PATCH", "/choice", set)));
}
/** First only what fits the rest of the set and the days without a repeat, and of these what suits the weather before the rest; the others wait behind a button, each with its reason. */
function swapSheet(t: Type) {
  const cur = by(S.c.choice[t]), other = ({ top: "dress", bottom: "dress", dress: "top" } as Partial<Record<Type, Type>>)[t], r = rules();
  const list = (x: Type) => S.c.garments.filter((g) => g.type === x && g.id !== cur?.id && (g.state === "in" || g.state === "wash")).map((g) => ({ g, m: match(g, wearing(put(S.c.choice, x, g.id)).filter((y) => y !== g), r) }));
  const tile = ({ g, m }: { g: Item; m: ReturnType<typeof match> }) => `<button class="opt" data-a="pick" data-id="${g.id}" data-t="${g.type}" ${g.state === "in" ? "" : "disabled"}><span class="im">${pic(g)}</span><b>${esc(g.name)}</b>${m.no.length ? tags([], m.no) : tags(m.ok)}${noted(m.notes)}<small>${ago(g.daysSinceWorn)}</small></button>`;
  const a = list(t), b = other ? list(other) : [], suited = (l: ReturnType<typeof list>) => l.filter((x) => !x.m.no.length).sort((x, y) => x.m.notes.length - y.m.notes.length), fit = suited(a), instead = suited(b), rest = [...a, ...b].filter((x) => x.m.no.length), d = day();
  const without = cur ? `<button class="opt" data-a="pick" data-id="" data-t="${t}"><span class="im no">${ic("x")}</span><b>בלי ${typeName(t)}</b>${t === "outer" && d && needsLayer(d) ? `<span class="mts"><span class="mt note">${isRainy(d) && !isHot(d) ? `${ic("umbrella")}צפוי גשם` : `${ic("hanger")}כדאי שכבה`}</span></span>` : ""}</button>` : "";
  sheet(cur ? `במקום ${cur.name}` : `להוסיף: ${typeName(t)}`, `<p class="note">${fit.length ? (fit.some((x) => x.m.notes.length) && fit.some((x) => !x.m.notes.length) ? "מה שמתאים למזג האוויר מופיע ראשון. אפשר לבחור כל בגד." : "התגיות מראות לפי מה הבגד מתאים לשאר הסט.") : a.length ? "אין היום בגד מהסוג הזה שמתאים. אפשר לראות את כולם, עם תגית על מה שלא מתאים." : "אין עוד בגד מהסוג הזה בארון."}</p>
  ${fit.length || without ? `<div class="tray">${fit.map(tile).join("")}${without}</div>` : ""}${instead.length ? `<h3>${other === "dress" ? "או שמלה במקום" : "או חולצה ומכנסיים"}</h3><div class="tray">${instead.map(tile).join("")}</div>` : ""}
  ${rest.length ? `<button class="ghost wide" data-a="show-all" id="allb">להראות הכול, עוד ${rest.length}</button><div id="rest" hidden><h3>פחות מתאים היום</h3><div class="tray">${rest.map(tile).join("")}</div></div>` : ""}`);
}

// ----- a set by chance -----
/** The set that was drawn, and what was chosen before the first draw. It is told as a draw until the choice is another one. */
let drawn: { set: Outfit; before: Outfit; from: string; weather: boolean } | null = null;
const drawnCard = () => {
  if (!drawn || !sameOutfit(drawn.set, S.c.choice)) return "";
  const note = dayNote(wearing(drawn.set), day());
  return `<section class="card drawn"><h2>${ic("dice")}הסט הזה הוגרל</h2><p>הוא יצא במקרה ${drawn.from}${drawn.weather ? "" : ", בלי לבדוק מזג אוויר"}.${note ? ` ${esc(note)}.` : ""} אף אחד לא שקל אם הוא יפה או מתאים ליום שלך.</p><p class="mut">אג'נט מחובר יכול לבחור איתך בשיחה, לפי האירוע וההוראות שלך.${drawn.before.hat || drawn.before.bag ? " כובע ותיק לא נכנסים להגרלה." : ""}</p>
  <div class="two"><button class="ghost" data-a="undraw">להחזיר את הקודם</button><button class="go" data-a="draw" data-v="again">להגריל שוב</button></div><button class="txt" data-a="tab" data-v="settings" data-to="c-agents">לחבר אג'נט</button></section>`;
};
/** What the chosen set lacks for the day. It is only told: nothing is kept from being chosen. */
function tellDay() {
  const el = maybe("wn"), said = maybe("wl"), now = dayNote(wearing(S.c.choice), day());
  if (el) el.innerHTML = now ? `${ic(now.startsWith("צפוי גשם") ? "umbrella" : now.startsWith("חם") ? "sun" : "hanger")}<span>${esc(now)}</span>` : "";
  // Heard once: it stays while the set is drawn again, and the card of a draw says it itself.
  const aloud = drawn && sameOutfit(drawn.set, S.c.choice) ? "" : now;
  if (said && said.textContent !== aloud) said.textContent = aloud;
}
/** Says that the set was drawn, or takes that away. Not written again when nothing changed, so it is heard once. */
function tellDraw() {
  tellDay();
  const dn = maybe("dn"), now = drawnCard(); if (dn && dn.dataset.now !== now) redrawn(() => { dn.dataset.now = now; dn.innerHTML = now; });
  const ft = maybe("ft"); if (ft && now) ft.textContent = "הסט הוגרל, בלי שיקול של אג'נט"; // the card may be under the edge of the screen
}
/** The set as the server has it now: an agent may have changed it since this page was read. */
async function latest() { await choices.settled(); await load(); const p = maybe("wx"); if (p) p.innerHTML = pill(); }
/** What it was drawn from, in words that hold also when only one is left. */
const drawnFrom = (h: NonNullable<ReturnType<typeof draw>>, day: boolean) => (h.only ? "כי הוא היחיד שעובר את הבדיקות"
  : h.of === 1 ? (h.best ? "כי הוא הכי מתאים להיום" : "כי הסט שמתאים יותר להיום כבר היה כאן")
    : `מתוך ${h.atLeast ? "יותר מ־" : ""}${h.of.toLocaleString("he-IL")} סטים ${!day ? "שעוברים את הבדיקות" : h.best ? "שהכי מתאימים להיום" : "שמתאימים קצת פחות להיום"}`);
let turning = false;
const inTheWash = () => { const all = S.c.garments.map((g) => (g.state === "wash" ? { ...g, state: "in" as const } : g)); return stops(all, rules())[0] !== "missing"; };
async function drawSet() {
  if (turning || guest()) return;
  turning = true; drawWear();
  try {
    if (await attempt(async () => { await latest(); return true; }) === undefined || !maybe("sl")) return;
    const r = rules(), hit = draw(S.c.garments, r, S.c.choice);
    if (!hit) {
      drawStage({ calmly: true });
      const no = stops(S.c.garments, r), few = no[0] === "missing", wash = few && inTheWash();
      return sheet("אין סט להגריל", `<p>${wash ? "חלק מהבגדים שצריך לסט שלם נמצאים עכשיו בכביסה." : few ? "להגרלה צריך בארון לפחות חולצה עם מכנסיים או חצאית, או שמלה, וגם נעליים." : "אין עכשיו סט שלם שעובר את כל הבדיקות."}</p>${no.length && !few ? `<p class="mut">זה מה שעוצר:</p>${tags([], no)}` : ""}<button class="go wide" data-a="${few ? "tab" : "shut"}" data-v="${wash ? "closet" : "add"}">${wash ? "לארון" : few ? `${ic("plus")}להוסיף בגד` : "לבחור ביד"}</button>`);
    }
    const set = (x: { type: Type; id: string }[]) => Object.fromEntries(x.map((g) => [g.type, g.id])) as Outfit;
    const outfit = set(hit.set), was = S.c.choice, before = drawn && sameOutfit(drawn.set, was) ? drawn.before : { ...was };
    // A few others pass by quickly on the way to the one that was drawn.
    if (!calm()) for (const ms of [70, 80, 100, 130, 170]) {
      const sl = maybe("sl");
      if (!sl) return; // they went to another screen
      sl.classList.remove("in"); sl.innerHTML = look(set(hit.pool[Math.floor(Math.random() * hit.pool.length)]!), false);
      await new Promise((ok) => setTimeout(ok, ms));
    }
    if (!maybe("sl")) return;
    if (!sameOutfit(S.c.choice, was)) return drawStage({ calmly: true }); // the page was read again meanwhile, and the set is another one
    drawn = { set: outfit, before, from: drawnFrom(hit, !!r.day), weather: !!r.day };
    choose(outfit, undefined, true);
    drawStage();
  } finally { turning = false; drawWear(); }
}
/** Back to the set from before the draws, unless someone chose another one meanwhile. */
async function undraw() {
  if (!drawn || turning) return;
  turning = true; drawWear();
  try {
    const d = drawn;
    if (await attempt(async () => { await latest(); return true; }) === undefined) return;
    drawn = null;
    if (sameOutfit(d.set, S.c.choice)) { choose(d.before, undefined, true); if (!(await taken)) drawn = d; } // not written: the way back stays
    drawStage({ calmly: true });
    if (!drawn) maybe("dr")?.focus({ preventScroll: true });
  } finally { turning = false; drawWear(); }
}

// ----- wearing -----
async function wear() {
  const undo = wornToday(), outfit = { ...S.c.choice };
  await attempt(async () => {
    await taken;
    if (!sameOutfit(outfit, S.c.choice)) return; // a change was refused, and the set on the screen is another one now
    if (isOld()) { await load(); if (undo ? !wornToday() : !sameOutfit(outfit, S.c.choice)) return drawStage({ calmly: true }); } // a page from yesterday must not write over yesterday
    const path = `/history/${S.c.today}`;
    if (undo) await api("DELETE", path); else await api("PUT", path, outfit);
    // It is written. What follows only reads, so a line that breaks now does not look like a day that was not kept.
    S.c.history = [...(undo ? [] : [{ date: S.c.today, outfit }]), ...S.c.history.filter((h) => h.date !== S.c.today)];
    await load().catch(() => undefined); // when each garment was last worn, as the server counts it
    if (!sameOutfit(outfit, S.c.choice)) drawStage({ calmly: true }); // someone else chose another set meanwhile
    if (undo) toast("ירד מההיסטוריה"); else { celebrate(); toast("הסט נשמר בהיסטוריה"); }
  }, { button: $("wear") as HTMLButtonElement });
  drawWear();
}
function celebrate() {
  const el = q("#sl .look");
  if (!el || calm()) return;
  el.classList.remove("worn"); void el.offsetWidth; el.classList.add("worn");
  const colors = wearing(S.c.choice).flatMap((g) => g.colors).map(paint);
  for (let i = 0; i < 26; i++) {
    const p = document.createElement("span"), a = (i / 26) * Math.PI * 2, d = 90 + ((i * 37) % 90);
    p.className = "spark";
    p.style.cssText = `background:${colors[i % colors.length]};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d * 1.3}px;--r:${(i * 97) % 540}deg`;
    el.append(p);
    setTimeout(() => p.remove(), 1000);
  }
}

// ----- what is behind the set -----
const RELATION = { neutral: "כולם ניטרליים", one: "צבע חזק אחד", tones: "גוונים של צבע אחד", neighbours: "צבעים קרובים בגלגל הצבעים", far: "צבעים רחוקים בגלגל הצבעים" };
export function aboutSet() {
  const g = wearing(S.c.choice), r = rules(), worn = wornToday(), seen = (l: Tag[]) => l.filter((t) => t !== "recent" || !worn), no = seen(whySet(g, r)), note = dayNote(g, r.day), ok = setOk(g, r), lines = S.c.preferences?.instructions ?? [];
  sheet("הסט של היום", `<div class="rows"><div class="row"><span class="tick ${no.length ? "no" : ""}">${ic(no.length ? "info" : "check")}</span><span class="nm"><b>${no.length ? "לא הכול מתאים" : note ? "הבגדים מתאימים זה לזה" : "הסט מתאים"}</b>${tags(ok, no)}${note ? `<small>${esc(note)}</small>` : ""}</span></div>
  ${g.length ? `<div class="row"><span class="nm"><b>צבעים</b><small>${RELATION[colorRelation(g)]}</small></span>${swatches(g.flatMap((x) => x.colors))}</div>` : ""}</div>
  <h3>ההוראות שלך לאג'נט</h3><div class="rows">${lines.length ? lines.map((x) => `<div class="row"><span class="nm">${esc(x)}</span></div>`).join("") : `<button class="row" data-a="instruction" data-v="new"><span class="tick idle">${ic("plus")}</span><span class="nm"><b>עוד אין הוראות</b><small>האג'נט בוחר רק מתוך ההתאמות. כדאי להוסיף הוראה</small></span>${ic("left")}</button>`}</div>
  ${g.length ? `<h3>הבגדים</h3><div class="rows">${g.map((x) => `<button class="row" data-a="garment" data-id="${x.id}" data-from="set"><span class="th">${pic(x)}</span><span class="nm"><b>${esc(x.name)}</b><small>${ago(x.daysSinceWorn)}</small>${tags([], seen(whyNot(x, r)))}${noted(notesOf(x, r.day))}</span>${ic("left")}</button>`).join("")}</div>` : ""}`);
}
export function historySheet() {
  sheet("מה נלבש לאחרונה", S.c.history.length ? `<div class="rows">${S.c.history.map((h) => `<div class="row hrow"><span class="nm"><b>${h.date === S.c.today ? "היום" : new Date(`${h.date}T12:00:00`).toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "2-digit" })}</b></span><span class="mini">${wearing(h.outfit).map((g) => `<button class="th" data-a="garment" data-id="${g.id}" data-from="history" aria-label="${esc(g.name)}">${pic(g)}</button>`).join("")}</span></div>`).join("")}</div>` : '<p class="mut">עוד לא נשמר כאן כלום. "לבשתי את זה" במסך היום שומר את הסט.</p>');
}
function weatherSheet() {
  const w = S.c.weather, d = day();
  // With a forecast the reasons carry its numbers; after "it is hot" there are none to show.
  const means = !d ? [] : !w ? [S.feel === "cold" ? "כדאי שכבה עליונה" : "", S.feel === "hot" ? "עדיף בלי בגדים חמים" : ""].filter(Boolean)
    : [isRainy(d) ? `סיכוי של ${d.rain}% לגשם: ${isHot(d) ? "עדיף נעליים לגשם" : "עדיף נעליים וג'קט לגשם"}` : "", d.min < 10 ? "מתחת ל־10 מעלות: כדאי שכבה עליונה" : "", d.max - d.min >= 8 ? `הפרש של ${d.max - d.min} מעלות: שכבה שאפשר להוריד` : "", isHot(d) ? "מעל 25 מעלות: עדיף בלי בגדים חמים" : ""].filter(Boolean);
  const rows = `<h3>מה זה אומר היום</h3><div class="rows">${means.map((m) => `<div class="row"><span class="tick">${ic("check")}</span><span class="nm">${m}</span></div>`).join("") || '<div class="row"><span class="nm">אין היום משהו מיוחד במזג האוויר</span></div>'}</div>${means.length ? '<p class="note">מזג האוויר משנה מה מוצע קודם. הוא לא חוסם אף בגד.</p>' : ""}`;
  const city = `<button class="ghost wide" data-a="city">${ic("pin")}להחליף עיר</button>`;
  if (!w) return sheet("מזג האוויר", `<p class="note">אין כרגע תחזית ל${esc(S.c.preferences?.city ?? "עיר")}. איך בחוץ היום?</p><div class="seg" role="group" aria-label="איך בחוץ">${(Object.keys(FEELS) as Feel[]).map((f) => `<button data-a="feel" data-v="${f}" aria-pressed="${S.feel === f}">${FEEL_NAMES[f]}</button>`).join("")}</div>${d ? rows : ""}${city}`);
  const hours = w.hours.filter((h, i) => i % 3 === 0 || i === w.hours.length - 1), lo = w.min - 2, hi = w.max + 2, x = (i: number) => 22 + i * (286 / Math.max(1, hours.length - 1)), y = (v: number) => 112 - ((v - lo) / (hi - lo)) * 72, step = x(1) - x(0);
  const line = hours.map((h, i) => (i ? `C${x(i) - step / 2} ${y(hours[i - 1]!.temp)} ${x(i) - step / 2} ${y(h.temp)} ${x(i)} ${y(h.temp)}` : `M${x(0)} ${y(h.temp)}`)).join("");
  sheet(`מזג האוויר ב${w.city}`, `<svg class="chart" viewBox="0 0 330 142" role="img" aria-label="${hours.map((h) => `${h.hour}:00: ${h.temp} מעלות`).join(", ")}" direction="ltr"><path d="${line} L${x(hours.length - 1)} 122 L${x(0)} 122Z" fill="var(--link)" opacity=".12"/><path class="ln" pathLength="1" d="${line}" fill="none" stroke="var(--link)" stroke-width="3.5" stroke-linecap="round"/>${hours.map((h, i) => `<circle cx="${x(i)}" cy="${y(h.temp)}" r="4.5" fill="var(--link)"/><text class="v" x="${x(i) + 2}" y="${y(h.temp) - 12}">${h.temp}°</text><text x="${x(i)}" y="140">${h.hour}:00</text>`).join("")}</svg>${rows}${city}<p class="note">התחזית של Open-Meteo. היא נקראת כשצריך אותה ולא נשמרת.</p>`);
}

/** Another day than the screen was drawn for: only what depends on it is written again. */
function newDay() { const p = maybe("wx"); if (p) p.innerHTML = pill(); tellDraw(); }
/** The forecast may come after the page: it is asked for once more, and only what depends on it is drawn. */
export async function lateWeather() {
  if (guest() || S.c.weather) return;
  const c = S.c, w = await api<typeof S.c.weather>("GET", "/weather").catch(() => null);
  if (!w || c !== S.c) return;
  S.c.weather = w;
  newDay();
}
export function watchToday() {
  on({
    swap: (_b, d) => swapSheet(d.t as Type),
    pick: (_b, d) => { const t = d.t as Type; closeSheet(); choose(put(S.c.choice, t, d.id || null), d.id ? t : undefined); },
    "show-all": () => { $("allb").hidden = true; $("rest").hidden = false; },
    draw: drawSet, undraw,
    wear, "about-set": aboutSet, history: historySheet, weather: weatherSheet,
    feel: (_b, d) => { S.feel = d.v as Feel; weatherSheet(); newDay(); },
  });
}
