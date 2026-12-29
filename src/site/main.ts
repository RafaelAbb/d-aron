// The site: which screen is open, and the menu that moves between them.
import type { Type } from "../core/words.ts";
import { addScreen, approve, drawAdd, isWorking, leaveAdd, photoFor, wantType, watchAdd } from "./add.ts";
import { ApiError, currentCloset, setCloset } from "./api.ts";
import { clearFilters, closetScreen, drawList, watchCloset } from "./closet.ts";
import { door, isDoor, watchDoors } from "./doors.ts";
import { garmentSheet, watchGarment } from "./garment.ts";
import { applyTheme, drawSettings, settingsScreen, watchSettings } from "./settings.ts";
import { guest, isOld, load, S, type Tab } from "./state.ts";
import { aboutSet, choose, drawStage, historySheet, lateWeather, todayScreen, watchToday } from "./today.ts";
import { $, calm, closeSheet, esc, ic, isOpen, maybe, on, q, redrawn, watchUi, type Icon } from "./ui.ts";

const PATHS: Record<Tab, string> = { today: "/", closet: "/closet", add: "/add", settings: "/settings" };
const SCREENS: Record<Tab, { html(): string; draw(): unknown }> = { today: { html: todayScreen, draw: () => drawStage() }, closet: { html: closetScreen, draw: drawList }, add: { html: addScreen, draw: drawAdd }, settings: { html: settingsScreen, draw: drawSettings } };
const tabHere = (): Tab => { const t = (Object.keys(PATHS) as Tab[]).find((k) => PATHS[k] === location.pathname) ?? "today"; return t === "add" && guest() ? "today" : t; };
const MENU: [Tab, string, Icon][] = [["closet", "הארון", "hanger"], ["today", "היום", "sun"], ["add", "הוספה", "plus"]];
const NAMES: Record<Tab, string> = { today: "היום", closet: "הארון", add: "הוספה", settings: "הגדרות" };
const menu = () => { $("n").innerHTML = MENU.filter(([t]) => t !== "add" || !guest()).map(([t, n, i]) => `<button data-a="tab" data-v="${t}" class="${t === "today" ? "home" : ""}" ${S.tab === t ? 'aria-current="page"' : ""}>${ic(i)}${n}</button>`).join(""); };

function go(tab: Tab, o: { push?: boolean } = {}) {
  if (S.tab === "add" && tab !== "add") leaveAdd();
  S.tab = tab;
  if (o.push && location.pathname !== PATHS[tab]) history.pushState(null, "", PATHS[tab]);
  menu();
  $("v").innerHTML = `<div class="view">${SCREENS[tab].html()}</div>`;
  void SCREENS[tab].draw();
  scrollTo(0, 0);
  document.title = `${NAMES[tab]} · D-Aron`;
  if (o.push) $("v").focus({ preventScroll: true });
}
/** The server was updated since this page was opened, so the page is an old one. Not while something is being filled: then the next time. */
let version = "";
const wasUpdated = () => { version ||= S.me!.version; return version !== S.me!.version && S.tab !== "add" && !isOpen(); };
/** Reads everything again and draws the same screen. */
async function refresh() {
  if (isDoor()) return void location.reload();
  await load();
  if (wasUpdated()) return void location.reload();
  void lateWeather();
  if (S.tab !== "add" || !isWorking()) go(S.tab); // a photo that is being cleaned stays where it is
}
/** Coming back to a page that was left open: what changed meanwhile shows, unless something is open or being filled. */
async function back() {
  if (document.visibilityState !== "visible" || isDoor() || !isOld() || isOpen() || S.tab === "add") return;
  const y = scrollY, tab = S.tab;
  try { await load(); } catch { return; }
  if (tab !== S.tab || isOpen()) return;
  if (wasUpdated()) return void location.reload();
  go(tab); scrollTo(0, y);
  void lateWeather();
}

async function open() {
  try { await load(); }
  catch (e) {
    if (e instanceof ApiError && e.status === 401) return; // on its way to signing in
    // A closet that was closed to them, or that they left: back to their own.
    if (e instanceof ApiError && e.status === 403 && currentCloset()) { setCloset(""); return open(); }
    $("v").innerHTML = `<div class="door"><h1>D-Aron</h1><p class="card" role="alert">${esc((e as Error).message)}</p><button class="go" data-a="again">לנסות שוב</button>${e instanceof ApiError && e.status === 403 ? '<button class="txt" data-a="sign-out">יציאה מהחשבון</button>' : ""}</div>`;
    return;
  }
  wasUpdated();
  q("nav")!.hidden = false;
  go(tabHere());
  void lateWeather();
}

/** A garment changed in a window over the page: what is behind it shows it too. */
const changed = () => redrawn(() => { if (S.tab === "closet") drawList(); else if (S.tab === "today") drawStage({ calmly: true }); });
applyTheme();
watchUi(refresh);
watchDoors();
watchToday(); watchCloset(garmentSheet); watchAdd({ changed });
watchSettings(async (same = false) => {
  const y = scrollY;
  await load();
  if (!same) { Object.assign(S, { cat: "all", onRail: "", feel: null }); Object.assign(S.filter, { colors: [], state: "", text: "" }); } // another closet has other clothes
  go(tabHere());
  if (same) scrollTo(0, y);
  void lateWeather();
});
watchGarment({
  changed,
  showChoice: (o, g) => { go("today", { push: true }); choose(o, g.type); },
  takePhoto: (g) => photoFor(g, () => go("add", { push: true })),
  approve: (g) => void approve(g),
  from: { set: aboutSet, history: historySheet },
});
on({
  tab: (_b, d) => { closeSheet(); const t = d.v as Tab; if (t === S.tab) scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" }); else go(t, { push: true }); if (d.to) maybe(d.to)?.scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" }); },
  lack: (_b, d) => { closeSheet(); wantType(d.t as Type); go("add", { push: true }); },
  "in-wash": (_b, d) => { closeSheet(); clearFilters(); S.cat = d.t === "hat" || d.t === "bag" ? "acc" : d.t!; S.onRail = S.c.garments.find((g) => g.type === d.t && g.state === "wash")?.id ?? ""; go("closet", { push: true }); },
  again: () => void open(),
});
document.addEventListener("visibilitychange", () => void back());
addEventListener("pageshow", () => void back());
addEventListener("popstate", () => { if (!isDoor()) { closeSheet(); go(tabHere()); } });
void (isDoor() ? door() : open());
