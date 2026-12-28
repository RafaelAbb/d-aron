// Settings, each part in a card of its own: the city, instructions for agents, days without a repeat, who sees the
// closet, agents, the look, the account, and, for whoever runs the server, the server.
import { SLOTS, TYPES, type Type } from "../core/words.ts";
import { api, currentCloset, setCloset } from "./api.ts";
import { dated, days, gaps, guest, inLine, S } from "./state.ts";
import { $, attempt, closeSheet, esc, ic, maybe, on, q, qa, redrawn, sheet, toast, type Icon } from "./ui.ts";

interface AgentRow { id: string; name: string; person: string; mine: boolean; edit: boolean; photos: boolean; lastUsedAt: string | null; expiresAt: string | null }
interface People { people: { id: string; name: string; level: string }[]; invitations: { id: string; name: string; expiresAt: string }[]; agents: AgentRow[]; mcp: string; signInForApps: boolean; version: string; backup: string | null }
interface Server { closets: { id: string; owner: string; people: number; bytes: number }[]; invitations: { id: string; name: string; expiresAt: string }[]; people: { id: string; name: string; email: string; admin: boolean }[] }
let P: People | null = null, V: Server | null = null;

const card = (id: string, icon: Icon, title: string, body: string) => `<section class="card set" id="${id}"><div class="hd">${ic(icon)}<h2>${title}</h2></div><div class="bd">${body}</div></section>`;
const paint = (id: string, body: string) => { const b = q(`#${id} .bd`); if (b) b.innerHTML = body; };
const field = (id: string, label: string, o: { max?: number; hint?: string; type?: string; auto?: string } = {}) => `<label>${label}<input type="${o.type ?? "text"}" id="${id}" maxlength="${o.max ?? 60}" placeholder="${o.hint ?? ""}" autocomplete="${o.auto ?? "off"}"></label>`;
const value = (id: string) => ($(id) as HTMLInputElement).value;
const line = '<p class="down" role="alert"></p>';
const prefs = () => S.c.preferences!;

const cityCard = () => `<button class="row" data-a="city"><span class="nm"><b>${esc(prefs().city)}</b><small>לפיה נקראת התחזית</small></span>${ic("left")}</button>`;
const instructionsCard = () => `<p class="note">מה שכתוב כאן הוא הוראות לאג'נטים, במילים שלך. האג'נט קורא אותן לפני שהוא בוחר לך סט. האפליקציה עצמה לא משתמשת בהן.</p>${prefs().instructions.length ? `<div class="rows">${prefs().instructions.map((r, i) => `<button class="row" data-a="instruction" data-v="${i}"><span class="nm">${esc(r)}</span>${ic("left")}</button>`).join("")}</div>` : '<div class="none"><b>עוד אין הוראות</b><small>אג\'נט שיתחבר יראה שזה ריק, ויגיד לך בשיחה שכדאי להוסיף. הוא יכול לבחור גם בלי.</small></div>'}<button class="txt" data-a="instruction" data-v="new">להוסיף הוראה</button>`;
const gapsCard = () => `<p class="note">כמה ימים לא להציע שוב בגד שנלבש.</p><div class="gaps">${SLOTS.map((t) => `<button data-a="gap" data-t="${t}"><span>${TYPES[t]}</span><b>${gaps()[t] ? days(gaps()[t]) : "לא משנה"}</b></button>`).join("")}</div>`;
const peopleCard = () => (!P ? '<p class="mut">רגע…</p>' : `<div class="rows">${P.people.map((x) => `<div class="row"><span class="av">${ic("people")}</span><span class="nm"><b>${esc(x.name)}</b><small>${x.level === "manage" ? "בעלים של הארון" : "רואה את הארון, ולא משנה כלום"}</small></span>${x.level === "manage" ? "" : `<button class="txt danger" data-a="remove-person" data-id="${x.id}" data-v="${esc(x.name)}">להסיר</button>`}</div>`).join("")}${P.invitations.map((i) => `<div class="row"><span class="av">${ic("clock")}</span><span class="nm"><b>${esc(i.name)}</b><small>הזמנה פתוחה עד ${dated(i.expiresAt)}</small></span><button class="txt" data-a="cancel-invite" data-id="${i.id}">לבטל</button></div>`).join("")}</div><button class="txt" data-a="invite">להזמין לראות את הארון</button>`);
const expired = (a: AgentRow) => !!a.expiresAt && Date.parse(a.expiresAt) <= Date.now();
const agentsCard = () => (!P ? '<p class="mut">רגע…</p>' : `<p class="note">אג'נט מתחבר לכתובת הזו, עם מפתח משלו${P.signInForApps ? " או באישור באתר" : ""}.</p><div class="key">${esc(P.mcp)}</div><button class="txt" data-a="copy" data-v="${esc(P.mcp)}">להעתיק את הכתובת</button><div class="rows">${P.agents.map((a) => `<button class="row" data-a="agent" data-id="${a.id}"><span class="av">${ic("bot")}</span><span class="nm"><b>${esc(a.name)}</b><small>${["צפייה", a.edit && "עריכה", a.photos && "תמונות"].filter(Boolean).join(", ")}${expired(a) ? " · המפתח פג" : ""}${a.mine ? "" : ` · של ${esc(a.person)}`}</small></span>${ic("left")}</button>`).join("")}</div><button class="txt" data-a="new-agent">לחבר אג'נט</button>`);
const theme = () => { try { return localStorage.getItem("daron:theme") ?? "auto"; } catch { return "auto"; } };
const themeCard = () => `<div class="seg" role="group" aria-label="מראה">${([["light", "בהיר"], ["dark", "כהה"], ["auto", "לפי המכשיר"]] as const).map(([k, n]) => `<button data-a="theme" data-v="${k}" aria-pressed="${theme() === k}">${n}</button>`).join("")}</div>`;
const accountCard = () => { const m = S.me!, others = m.closets.filter((c) => c.id !== S.c.id); return `<div class="rows"><div class="row"><span class="nm"><b>${esc(m.person.name)}</b><small><bdi>${esc(m.person.email)}</bdi></small></span></div>${others.map((c) => `<button class="row" data-a="open-closet" data-id="${c.id}"><span class="av">${ic("hanger")}</span><span class="nm"><b>${c.level === "manage" ? "הארון שלי" : `הארון של ${esc(c.owner)}`}</b><small>לפתוח</small></span>${ic("left")}</button>`).join("")}<button class="row" data-a="password"><span class="nm">להחליף סיסמה</span>${ic("left")}</button>${m.sessions > 1 ? '<button class="row" data-a="sign-out-others"><span class="nm">לנתק את שאר המכשירים</span></button>' : ""}${guest() ? '<button class="row danger" data-a="leave"><span class="nm">לצאת מהארון הזה</span></button>' : ""}<button class="row" data-a="sign-out"><span class="nm">יציאה מהחשבון</span></button></div>`; };
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} מגה־בייט` : `${Math.ceil(n / 1000)} קילו־בייט`);
const serverCard = () => (!V || !P ? '<p class="mut">רגע…</p>' : `<p class="note">גרסה ${esc(P.version)}. ${P.backup ? `גיבוי אחרון: ${dated(P.backup)}` : "עוד לא נעשה גיבוי"}. כאן רואים שארונות קיימים, ולא מה יש בהם.</p><div class="rows">${V.closets.map((c) => `<div class="row"><span class="av">${ic("hanger")}</span><span class="nm"><b>הארון של ${esc(c.owner)}</b><small>${size(c.bytes)}</small></span>${c.id === S.c.id ? "" : `<button class="txt danger" data-a="remove-closet" data-id="${c.id}" data-v="${esc(c.owner)}">להסיר</button>`}</div>`).join("")}${V.invitations.map((i) => `<div class="row"><span class="av">${ic("clock")}</span><span class="nm"><b>${esc(i.name)}</b><small>הזמנה לארון משלו, עד ${dated(i.expiresAt)}</small></span><button class="txt" data-a="cancel-owner" data-id="${i.id}">לבטל</button></div>`).join("")}${V.people.filter((x) => x.id !== S.me!.person.id).map((x) => `<div class="row"><span class="av">${ic("people")}</span><span class="nm"><b>${esc(x.name)}</b><small><bdi>${esc(x.email)}</bdi></small></span><button class="txt" data-a="reset-person" data-id="${x.id}" data-v="${esc(x.name)}">סיסמה חדשה</button></div>`).join("")}</div><button class="txt" data-a="invite-owner">להזמין מישהו לפתוח ארון משלו</button>`);

export const settingsScreen = () => `<div class="pad"><header class="top"><div><h1>הגדרות</h1></div><button class="round" data-a="tab" data-v="today" aria-label="חזרה">${ic("x")}</button></header>
  ${guest() ? "" : card("c-city", "pin", "עיר", cityCard()) + card("c-rules", "list", "הוראות לאג'נטים", instructionsCard()) + card("c-gaps", "redo", "ימים בלי חזרה", gapsCard()) + card("c-people", "people", "מי רואה את הארון", peopleCard())}
  ${card("c-agents", "bot", "אג'נטים", agentsCard())}${card("c-theme", "sun", "מראה", themeCard())}${card("c-account", "key", "החשבון", accountCard())}${S.me!.serverAdmin && !guest() ? card("c-server", "server", "השרת", serverCard()) : ""}</div>`;
/** Whose people and agents are shown. */
let of = "";
export async function drawSettings() {
  if (of !== S.c.id) { of = S.c.id; P = null; V = null; paint("c-people", peopleCard()); paint("c-agents", agentsCard()); }
  await attempt(async () => {
    [P, V] = await Promise.all([api<People>("GET", "/closet/people"), S.me!.serverAdmin && !guest() ? api<Server>("GET", "/admin") : null]);
    paint("c-people", peopleCard()); paint("c-agents", agentsCard()); paint("c-server", serverCard());
  });
}
type Prefs = NonNullable<typeof S.c.preferences>;
const inOrder = inLine<Prefs>((now) => { S.c.preferences = now; paint("c-gaps", gapsCard()); paint("c-rules", instructionsCard()); const b = maybe("gapb"), t = b?.dataset.of as Type | undefined; if (b && t) redrawn(() => { b.innerHTML = gapBody(t); }); });
/** Writes a setting. A refusal stays in the window that asked for it. */
async function setPreferences(set: object, then: () => void, button?: HTMLElement | null) {
  const r = await attempt(() => api<Prefs>("PATCH", "/preferences", set), { button: button as HTMLButtonElement, line: q("#in .down") });
  if (r) { S.c.preferences = r; then(); }
}

// ----- city -----
function citySheet() {
  sheet("עיר", `${field("cq", "שם העיר", { hint: "למשל: חיפה" })}${line}<div class="rows" id="cl"></div>`);
  let timer = 0, turn = 0;
  $("cq").oninput = () => { clearTimeout(timer); timer = window.setTimeout(async () => {
    const name = value("cq").trim(), mine = ++turn;
    if (name.length < 2) { $("cl").innerHTML = ""; return; }
    const r = await attempt(() => api<{ name: string; country: string; region: string }[]>("GET", `/cities?${new URLSearchParams({ name })}`), { line: q("#in .down") });
    if (!r || mine !== turn || !maybe("cl")) return;
    // The forecast goes by the name alone, so for each name only the first place is offered.
    const seen = r.filter((c, i) => r.findIndex((x) => x.name === c.name) === i);
    $("cl").innerHTML = seen.map((c) => `<button class="row" data-a="pick-city" data-v="${esc(c.name)}"><span class="nm"><b>${esc(c.name)}</b><small>${esc([c.region, c.country].filter(Boolean).join(", "))}</small></span></button>`).join("") || '<p class="mut">לא נמצאה עיר בשם הזה</p>';
  }, 350); };
  $("cq").focus();
}

// ----- instructions and days -----
let which = "new";
function instructionSheet(k: string) {
  which = k;
  const isNew = k === "new";
  sheet(isNew ? "הוראה חדשה לאג'נט" : "הוראה לאג'נט", `<label>במילים שלך<textarea id="rt" maxlength="200" placeholder="למשל: לא את הירוקה עם החצאית החומה">${isNew ? "" : esc(prefs().instructions[Number(k)] ?? "")}</textarea></label>${isNew ? `<div class="wrap">${["בשישי משהו נוח", "לא שחור מכף רגל עד ראש", "לפגישות תמיד נעליים סגורות"].map((t) => `<button class="chip" data-a="example" data-v="${t}">${t}</button>`).join("")}</div>` : ""}${line}<button class="go wide" data-a="save-instruction">לשמור</button>${isNew ? "" : '<button class="txt danger wide" data-a="delete-instruction">להסיר את ההוראה</button>'}`);
}
const gapBody = (t: Type) => { const n = gaps()[t]; return `<div class="step"><button class="round" data-a="set-gap" data-t="${t}" data-v="${n - 1}" aria-label="פחות ימים" ${n ? "" : "disabled"}>${ic("minus")}</button><b aria-live="polite">${n ? days(n) : "לא משנה"}</b><button class="round" data-a="set-gap" data-t="${t}" data-v="${n + 1}" aria-label="יותר ימים" ${n >= 30 ? "disabled" : ""}>${ic("plus")}</button></div><p class="note">${n ? `אחרי שנלבש, הבגד לא יוצע שוב במשך ${days(n)}.` : "אפשר להציע שוב גם למחרת."}</p><button class="chip any" data-a="set-gap" data-t="${t}" data-v="0" aria-pressed="${!n}">לא משנה</button>`; };
function setGap(b: HTMLElement, t: Type, n: number) {
  const before = { ...prefs(), gaps: { ...gaps() } }, label = b.getAttribute("aria-label"), to = Math.max(0, Math.min(30, n));
  gaps()[t] = to;
  $("gapb").innerHTML = gapBody(t); paint("c-gaps", gapsCard());
  (q<HTMLElement>(`#gapb [aria-label="${label}"]:not(:disabled)`) ?? q("#gapb .any"))?.focus({ preventScroll: true });
  void inOrder.send(before, () => api<Prefs>("PATCH", "/preferences", { gaps: { [t]: to } }));
}

// ----- people and agents -----
const linkSheet = (title: string, link: string, note: string) => sheet(title, `<div class="key">${esc(link)}</div><p class="note">${note}</p><div class="two"><button class="ghost" data-a="copy" data-v="${esc(link)}">${ic("copy")}להעתיק</button><button class="go" data-a="shut">סיום</button></div>`);
const nameSheet = (title: string, note: string, label: string, hint: string, act: string, button: string, after: string) => { sheet(title, `<p class="mut">${note}</p>${field("nm", label, { hint, max: 40 })}${line}<button class="go wide" data-a="${act}">${button}</button><p class="note">${after}</p>`); $("nm").focus(); };
async function makeLink(b: HTMLElement, path: string, title: string, note: string) { const r = await attempt(() => api<{ link: string }>("POST", path, { name: value("nm").trim() || "הזמנה" }), { button: b as HTMLButtonElement, line: q("#in .down") }); if (r) { linkSheet(title, r.link, note); void drawSettings(); } }
let agentId = "";
const permits = new Map<string, ReturnType<typeof inLine<{ edit: boolean; photos: boolean }>>>();
function agentSheet(id: string) {
  const a = P?.agents.find((x) => x.id === id);
  if (!a) return;
  agentId = id;
  const sw = (k: "edit" | "photos" | "", name: string, note: string) => `<button class="sw" role="switch" aria-checked="${!k || a[k]}" ${k && !guest() ? `data-a="permit" data-v="${k}"` : "disabled"}><span class="nm"><b>${name}</b><small>${note}</small></span><i></i></button>`;
  sheet(a.name, `<div>${sw("", "צפייה", guest() ? "קורא את הבגדים ואת הסט, בטקסט" : "קורא בגדים, סט והיסטוריה בטקסט. תמיד פעיל")}${guest() ? "" : sw("edit", "עריכה", "בונה את הסט, ומוסיף בגדים עם אותם שדות של הטופס") + sw("photos", "תמונות", "מקבל תמונות של בגדים שביקש, והן עוברות לשירות שמריץ אותו")}</div><p class="note">אג'נט לא מנהל אנשים, מפתחות או הגדרות, ולא מוחק בגדים.${a.lastUsedAt ? ` פעל לאחרונה: ${dated(a.lastUsedAt)}.` : ""}${a.expiresAt ? expired(a) ? " המפתח פג. כדי להמשיך מחברים אותו מחדש." : ` המפתח בתוקף עד ${dated(a.expiresAt)}.` : ""}</p><button class="txt danger" data-a="remove-agent">לנתק את האג'נט</button>`);
}
/** A question before something that cannot be taken back with one press. */
let sure: (() => Promise<unknown>) | null = null;
const ask = (title: string, note: string, yes: string, run: () => Promise<unknown>) => { sure = run; sheet(title, `<p class="mut">${note}</p>${line}<div class="two"><button class="ghost" data-a="shut">לא עכשיו</button><button class="ghost danger" data-a="sure">${yes}</button></div>`); };

export function applyTheme(k = theme()) { if (k === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = k; }
/** `reopen` reads and draws everything again; `same`: it is the same closet, so the page stays where it is. */
export function watchSettings(reopen: (same?: boolean) => Promise<void>) {
  on({
    city: citySheet, "pick-city": (_b, d) => setPreferences({ city: d.v }, () => { closeSheet(); void reopen(true); }),
    instruction: (_b, d) => instructionSheet(d.v!), example: (_b, d) => { ($("rt") as HTMLTextAreaElement).value = d.v!; $("rt").focus(); },
    "save-instruction": (b) => { const t = value("rt").trim(); if (!t) return toast("עוד לא נכתבה הוראה"); const l = [...prefs().instructions]; if (which === "new") l.push(t); else l[Number(which)] = t; return setPreferences({ instructions: l }, () => { closeSheet(); paint("c-rules", instructionsCard()); toast("נשמר. האג'נט יקרא את זה בבחירה הבאה"); }, b); },
    "delete-instruction": (b) => setPreferences({ instructions: prefs().instructions.filter((_, i) => i !== Number(which)) }, () => { closeSheet(); paint("c-rules", instructionsCard()); }, b),
    gap: (_b, d) => sheet(`ימים בלי חזרה: ${TYPES[d.t as Type]}`, `<div id="gapb" data-of="${d.t}">${gapBody(d.t as Type)}</div><button class="go wide" data-a="shut">סיום</button>`), "set-gap": (b, d) => setGap(b, d.t as Type, Number(d.v)),
    invite: () => nameSheet("הזמנה לארון", "מי שמוזמן רואה את הבגדים והתמונות, ולא יכול לשנות כלום.", "שם, בשבילך", "למשל: חברה מהעבודה", "make-invite", "ליצור קישור", "הקישור עובד פעם אחת, ובתוך 7 ימים."),
    "make-invite": (b) => makeLink(b, "/closet/invitations", "הקישור מוכן", "מוצג פעם אחת בלבד. מי שיפתח אותו יוכל לראות את הארון."),
    "cancel-invite": async (_b, d) => { await api("DELETE", `/closet/invitations/${d.id}`); await drawSettings(); },
    "remove-person": (_b, d) => ask(`להסיר את ${d.v}?`, "הארון ייסגר מיד, גם לאג'נטים של האדם הזה.", "להסיר", () => api("DELETE", `/closet/people/${d.id}`)),
    agent: (_b, d) => agentSheet(d.id!), "new-agent": () => nameSheet("חיבור אג'נט", "האג'נט מתחיל בצפייה בלבד. עריכה ותמונות מפעילים בנפרד.", "שם", "למשל: העוזר בטלפון", "make-agent", "ליצור מפתח", "המפתח בתוקף ל־90 ימים."),
    "make-agent": async (b) => { const r = await attempt(() => api<{ id: string; key: string }>("POST", "/closet/agents", { name: value("nm").trim() || "אג'נט חדש" }), { button: b as HTMLButtonElement, line: q("#in .down") }); if (r) { linkSheet("המפתח מוכן", r.key, "מוצג פעם אחת בלבד. מדביקים אותו באג'נט, בשדה Bearer, יחד עם הכתובת שבהגדרות."); void drawSettings(); } },
    permit: (b, d) => {
      const a = P!.agents.find((x) => x.id === agentId)!, k = d.v as "edit" | "photos", before = { edit: a.edit, photos: a.photos }, to = !a[k];
      a[k] = to; b.setAttribute("aria-checked", String(to));
      if (!permits.has(a.id)) permits.set(a.id, inLine<typeof before>((now) => { Object.assign(P?.agents.find((x) => x.id === a.id) ?? {}, now); if (agentId === a.id) for (const x of qa('[data-a="permit"]')) x.setAttribute("aria-checked", String(now[x.dataset.v as "edit"])); paint("c-agents", agentsCard()); }));
      void permits.get(a.id)!.send(before, () => api<typeof before>("PATCH", `/closet/agents/${a.id}`, { [k]: to })); // only what was pressed
    },
    "remove-agent": async (b) => { if (await attempt(() => api("DELETE", `/closet/agents/${agentId}`), { button: b as HTMLButtonElement })) { closeSheet(); toast("האג'נט נותק"); await drawSettings(); } },
    theme: (_b, d) => { try { localStorage.setItem("daron:theme", d.v!); } catch { /* fine without */ } applyTheme(d.v); for (const x of qa('[data-a="theme"]')) x.setAttribute("aria-pressed", String(x.dataset.v === d.v)); },
    "open-closet": async (_b, d) => { const was = currentCloset(); setCloset(d.id!); try { await reopen(); } catch (e) { setCloset(was); throw e; } },
    password: () => sheet("להחליף סיסמה", `${field("p1", "הסיסמה עכשיו", { type: "password", auto: "current-password", max: 128 })}${field("p2", "סיסמה חדשה, לפחות 10 תווים", { type: "password", auto: "new-password", max: 128 })}<label class="tickline"><input type="checkbox" id="p3" checked><span><b>לנתק גם את האג'נטים שלי</b><small>כדאי, אם מישהו אחר ידע את הסיסמה</small></span></label>${line}<button class="go wide" data-a="save-password">לשמור</button><p class="note">שאר המכשירים יתנתקו.</p>`),
    "save-password": async (b) => { if (await attempt(() => api("PUT", "/me/password", { current: value("p1"), next: value("p2"), agents: ($("p3") as HTMLInputElement).checked ? "disconnect" : "keep" }), { button: b as HTMLButtonElement, line: q("#in .down") })) { closeSheet(); toast("הסיסמה הוחלפה"); await reopen(true); } },
    "sign-out-others": async () => { await api("DELETE", "/me/other-sessions"); toast("שאר המכשירים נותקו"); await reopen(true); },
    "sign-out": async () => { await api("POST", "/sign-out"); setCloset(""); location.assign("/sign-in"); },
    leave: () => ask("לצאת מהארון הזה?", "כדי לחזור צריך הזמנה חדשה.", "לצאת", async () => { await api("DELETE", `/closet/people/${S.me!.person.id}`); setCloset(""); location.assign("/"); }),
    "invite-owner": () => nameSheet("ארון חדש בשרת", "מי שמוזמן מקבל ארון ריק משלו, ורק הוא מחליט מי יראה אותו. מי שמנהל את המחשב של השרת יכול טכנית להגיע לקבצים.", "שם, בשבילך", "", "make-owner", "ליצור קישור", "הקישור עובד פעם אחת, ובתוך 7 ימים."),
    "make-owner": (b) => makeLink(b, "/admin/invitations", "הקישור מוכן", "מוצג פעם אחת בלבד."), "cancel-owner": async (_b, d) => { await api("DELETE", `/admin/invitations/${d.id}`); await drawSettings(); },
    "remove-closet": (_b, d) => ask(`להסיר את הארון של ${d.v}?`, "הארון ייסגר לכולם. הקבצים שלו זזים הצידה בשרת ולא נמחקים.", "להסיר", () => api("DELETE", `/admin/closets/${d.id}`)),
    "reset-person": async (_b, d) => { const r = await attempt(() => api<{ link: string }>("POST", `/admin/people/${d.id}/reset`)); if (r) linkSheet(`סיסמה חדשה ל${d.v}`, r.link, "הקישור עובד פעם אחת, במשך יום. מוצג רק עכשיו."); },
    sure: async (b) => { const run = sure; if (run && await attempt(run, { button: b as HTMLButtonElement, line: q("#in .down") }) !== undefined) { closeSheet(); await drawSettings(); } },
  });
}
