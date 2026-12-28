// The pages before the closet itself: signing in, the first setup, an invitation, a new password, letting an
// agent's app in, and sending one photo through a one-time link.
import { api, ApiError, nextOf, setCloset } from "./api.ts";
import { HOOK } from "./look.ts";
import { askPhoto, takenPhoto } from "./add.ts";
import { $, attempt, esc, ic, on, q } from "./ui.ts";

const parts = () => location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
const input = (name: string, label: string, o: { type?: string; auto?: string; value?: string; hint?: string; min?: number } = {}) => `<label>${label}<input name="${name}" type="${o.type ?? "text"}"${o.auto ? ` autocomplete="${o.auto}"` : ""} value="${esc(o.value ?? "")}"${o.min ? ` minlength="${o.min}"` : ""} required maxlength="128"${o.type ? ' dir="ltr"' : ""}>${o.hint ? `<small>${o.hint}</small>` : ""}</label>`;
const PASSWORD = { type: "password", auto: "new-password", min: 10, hint: "לפחות 10 תווים. משפט קצר עובד טוב" }, MAIL = { type: "email", auto: "username", hint: "רק לכניסה. לא נשלח אליו כלום" };
const page = (title: string, body: string) => { $("v").innerHTML = `<div class="door"><svg class="mark" viewBox="-23 0 96 62" aria-hidden="true">${HOOK}</svg><h1>${title}</h1>${body}</div>`; };
const form = (kind: string, fields: string, button: string) => `<form data-door="${kind}" class="card">${fields}<p class="down" role="alert"></p><button class="go wide">${button}</button></form>`;

async function signIn() { page("D-Aron", `${form("sign-in", input("email", "מייל", { type: "email", auto: "username" }) + input("password", "סיסמה", { type: "password", auto: "current-password" }), "כניסה")}<p class="mut">מצטרפים רק עם קישור הזמנה. שכחת סיסמה? מי שמנהל את השרת יכול לשלוח קישור חד־פעמי לסיסמה חדשה.</p>`); }
async function setup(token: string) {
  await api("GET", `/setup/${encodeURIComponent(token)}`);
  page("ברוכים הבאים", `<p>זה החשבון הראשון. הוא מנהל את השרת, ומקבל ארון משלו.</p>${form("setup", input("name", "שם", { auto: "name" }) + input("email", "מייל", MAIL) + input("password", "סיסמה", PASSWORD), "יצירת החשבון")}`);
}
async function invite(token: string) {
  const i = await api<{ kind: "look" | "own"; from: string; me: string | null }>("GET", `/invite/${encodeURIComponent(token)}`);
  page(i.kind === "own" ? "ארון משלך" : `הארון של ${esc(i.from)}`, `<p>${i.kind === "own" ? `הזמנה מ${esc(i.from)} לפתוח כאן ארון. הוא ריק, ורק מי שיוזמן אליו יראה מה יש בו. מי שמנהל את המחשב של השרת יכול טכנית להגיע לקבצים.` : `הזמנה מ${esc(i.from)} לראות את הארון. רואים את הבגדים, ולא משנים כלום.`}</p>${i.me ? `<button class="go wide" data-a="join" data-v="${esc(token)}">להמשיך בתור ${esc(i.me)}</button><p class="down" role="alert"></p><p class="mut">או עם חשבון חדש:</p>` : ""}${form("invite", input("name", "שם", { auto: "name" }) + input("email", "מייל", MAIL) + input("password", "סיסמה", PASSWORD), "יצירת חשבון")}${i.me ? "" : `<p class="mut">כבר יש לך חשבון כאן? <a href="/sign-in?next=${encodeURIComponent(location.pathname)}">להיכנס</a></p>`}`);
}
async function reset(token: string) { const r = await api<{ name: string }>("GET", `/reset/${encodeURIComponent(token)}`); page("סיסמה חדשה", `<p>לחשבון של ${esc(r.name)}. כל המכשירים והאג'נטים שמחוברים עכשיו יתנתקו.</p>${form("reset", input("password", "סיסמה חדשה", PASSWORD), "לשמור ולהיכנס")}`); }
async function connect(id: string) {
  const c = await api<{ app: string; returnsTo: string; closets: { id: string; owner: string; level: string }[] }>("GET", `/connect/${encodeURIComponent(id)}`), mine = c.closets.some((x) => x.level !== "view");
  const tick = (name: string, title: string, note: string, fixed = false) => `<label class="tickline"><input type="checkbox" name="${name}" value="1" ${fixed ? "checked disabled" : ""}><span><b>${title}</b><small>${note}</small></span></label>`;
  page("לחבר אג'נט?", `<p><b>${esc(c.app)}</b> מבקש גישה לארון. אחרי האישור חוזרים אל <bdi>${esc(c.returnsTo)}</bdi>.</p><p class="mut">השם הוא מה שהאפליקציה כתבה על עצמה. לאשר רק אם התחלת את החיבור עכשיו.</p><form data-door="connect" class="card">${c.closets.length > 1 ? `<label>לאיזה ארון<select name="closet">${c.closets.map((x) => `<option value="${esc(x.id)}">${x.level === "manage" ? "הארון שלי" : `הארון של ${esc(x.owner)}`}</option>`).join("")}</select></label>` : ""}${tick("look", "צפייה", "קורא את הארון בטקסט", true)}${mine ? tick("edit", "עריכה", "בונה את הסט, ומוסיף ומתקן בגדים") + tick("photos", "תמונות", "מקבל תמונות של בגדים שביקש, והן עוברות לשירות שמריץ אותו") : ""}<p class="down" role="alert"></p><button class="go wide" name="allow" value="1">לאשר</button><button class="ghost wide" name="deny" value="1" formnovalidate>לא עכשיו</button></form>`);
}
async function upload(token: string) {
  const u = await api<{ name: string }>("GET", `/uploads/${encodeURIComponent(token)}`);
  page("תמונה לבגד", `<p>${esc(u.name)}</p><section class="card" id="up"><p class="mut">בגד אחד, על קולב או על משטח חלק, בלי אדם בתמונה. הקישור עובד פעם אחת.</p><div class="panel"><button class="go" data-a="up-camera">לצלם</button><button class="ghost" data-a="up-gallery">${ic("image")}מהתמונות</button></div><p class="down" role="alert"></p></section>`);
}
async function sendUpload(camera: boolean) {
  askPhoto(camera, async () => {
    const p = takenPhoto(), b = q<HTMLButtonElement>('[data-a="up-camera"]');
    if (!p || !b) return;
    b.textContent = "שולח ומנקה את הרקע…";
    const r = await attempt(() => api<{ problem: string | null; waits: boolean }>("PUT", `/uploads/${encodeURIComponent(parts()[1] ?? "")}`, p), { button: b, line: q(".down") });
    if (r) $("up").innerHTML = `<h2>${ic("check")} התמונה הגיעה</h2><p class="mut">${r.waits ? "היא דומה לבגד שכבר בארון, ולכן היא מחכה שם לאישור." : r.problem ? `הרקע לא ירד: ${esc(r.problem)}. הבגד נשמר עם הרקע.` : "הבגד בארון. אפשר לסגור את הדף."}</p>`; else b.textContent = "לצלם";
  });
}

const PAGES: Record<string, (x: string) => Promise<void>> = { "sign-in": signIn, setup, invite, reset, connect, upload };
export const isDoor = () => (parts()[0] ?? "") in PAGES;
export async function door() {
  const [at = "", x = ""] = parts();
  document.body.classList.add("outside");
  try { await PAGES[at]!(x); } catch (e) {
    if (e instanceof ApiError && e.status === 401) return location.replace(`/sign-in?next=${encodeURIComponent(location.pathname)}`);
    page("D-Aron", `<p class="card" role="alert">${esc((e as Error).message)}</p><a class="go" href="/">לדף הראשי</a>`);
  }
}
const SEND: Record<string, (v: Record<string, string>, pressed: string, x: string) => Promise<unknown>> = {
  "sign-in": async (v) => { await api("POST", "/sign-in", v); location.replace(nextOf(location.search, location.origin)); },
  setup: async (v, _p, x) => { await api("POST", `/setup/${encodeURIComponent(x)}`, v); setCloset(""); location.replace("/"); },
  invite: async (v, _p, x) => { const r = await api<{ closet: string }>("POST", `/invite/${encodeURIComponent(x)}`, v); setCloset(r.closet); location.replace("/"); },
  reset: async (v, _p, x) => { await api("POST", `/reset/${encodeURIComponent(x)}`, v); location.replace("/"); },
  connect: async (v, pressed, x) => { const r = await api<{ go: string }>("POST", `/connect/${encodeURIComponent(x)}`, { allow: pressed === "allow", edit: v.edit === "1", photos: v.photos === "1", ...(v.closet ? { closet: v.closet } : {}) }); location.assign(r.go); },
};
export function watchDoors() {
  document.addEventListener("submit", (e) => {
    const f = e.target as HTMLFormElement, button = (e as SubmitEvent).submitter as HTMLButtonElement | null, run = SEND[f.dataset.door ?? ""];
    if (!run) return;
    e.preventDefault();
    const v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, String(x)]));
    void attempt(() => run(v, button?.name ?? "", parts()[1] ?? ""), { button, line: q(".down", f) });
  });
  on({
    join: (b, d) => attempt(async () => { const r = await api<{ closet: string }>("POST", `/invite/${encodeURIComponent(d.v!)}`, { join: true }); setCloset(r.closet); location.replace("/"); }, { button: b as HTMLButtonElement, line: q(".down") }),
    "up-camera": () => sendUpload(true), "up-gallery": () => sendUpload(false),
  });
}
