// What the site knows: the open closet as the server last told it, and what the person is looking at.
import { garmentsOf, NOTES, TAGS, type Note, type Rules, type Tag } from "../core/match.ts";
import { FEELS, START_GAPS, TYPES, type Day, type Feel, type Garment, type Gaps, type Outfit, type Type, type Weather } from "../core/words.ts";
import { api } from "./api.ts";
import { ic, toast } from "./ui.ts";

export interface Pic { url: string; width: number; height: number }
export interface Item extends Garment { photo: (Pic & { kind: "original" | "clean" }) | null; original: Pic | null; clean: Pic | null; added: string | null; lastWorn: string | null; daysSinceWorn: number | null }
export interface Me { person: { id: string; name: string; email: string }; serverAdmin: boolean; sessions: number; version: string; closets: { id: string; name: string; owner: string; level: "view" | "edit" | "manage" }[] }
interface Closet { id: string; owner: string; level: "view" | "edit" | "manage"; today: string; garments: Item[]; choice: Outfit; history: { date: string; outfit: Outfit }[]; preferences: { city: string; instructions: string[]; gaps: Gaps } | null; weather: Weather | null }

export const S = {
  me: null as Me | null,
  c: { id: "", owner: "", level: "view", today: "", garments: [], choice: {}, history: [], preferences: null, weather: null } as Closet,
  /** What the person said about the day when there is no forecast. */
  feel: null as Feel | null,
  tab: "today" as Tab,
  view: "rail" as "rail" | "grid", cat: "all", filter: { colors: [] as string[], state: "", text: "" }, onRail: "",
};
export type Tab = "today" | "closet" | "add" | "settings";

let read = 0;
export async function load() { [S.me, S.c] = await Promise.all([api<Me>("GET", "/me"), api<Closet>("GET", "/closet")]); read = Date.now(); }
/** The page may have been open since yesterday, or another phone or an agent may have changed the closet. */
export const isOld = (minutes = 2) => !!read && Date.now() - read > minutes * 60_000;
/** Someone who was invited to look changes nothing, so nothing here offers it. */
export const guest = () => S.c.level === "view";
export const by = (id: string | undefined) => S.c.garments.find((g) => g.id === id);
export const gaps = (): Gaps => S.c.preferences?.gaps ?? START_GAPS;
export const day = (): Day | null => S.c.weather ?? (S.feel ? FEELS[S.feel] : null);
export const rules = (): Rules => ({ day: day(), gaps: gaps(), worn: Object.fromEntries(S.c.garments.filter((g) => g.daysSinceWorn !== null).map((g) => [g.id, g.daysSinceWorn!])) });
export const wearing = (o: Outfit) => garmentsOf(o, by) as Item[];
/** Puts a garment as the server answered it in the place of what was known. */
export function keep(g: Item) { const i = S.c.garments.findIndex((x) => x.id === g.id); if (i < 0) S.c.garments.unshift(g); else S.c.garments[i] = g; }

/**
 * Changes to one thing (the choice, a garment, the settings) go out one at a time, in the order they were pressed. The
 * screen shows each at once; when the last one was answered, `show` gets what the server really has, so a change
 * that was refused never stays on the screen, and quick presses do not undo each other.
 */
export function inLine<T>(show: (now: T, refused: boolean) => void) {
  let last: Promise<unknown> = Promise.resolve(), waiting = 0, has: T, refused = false;
  return {
    /** `before`: how it was before this press. Answers whether the server took the change. */
    async send(before: T, fn: () => Promise<T>): Promise<boolean> {
      if (!waiting) { has = before; refused = false; }
      waiting++;
      const mine = last.then(fn);
      last = mine.catch(() => undefined);
      let ok = true;
      try { has = await mine; } catch (e) { ok = false; refused = true; toast((e as Error).message); }
      if (!--waiting) show(has!, refused);
      return ok;
    },
    settled: () => last,
  };
}

// ----- words -----
export const ago = (d: number | null) => (d === null ? "עוד לא נלבש" : d === 0 ? "נלבש היום" : d === 1 ? "נלבש אתמול" : d === 2 ? "נלבש לפני יומיים" : d > 10 ? `נלבש לפני ${d} יום` : `נלבש לפני ${d} ימים`);
export const days = (n: number) => (n === 1 ? "יום אחד" : n === 2 ? "יומיים" : n > 10 ? `${n} יום` : `${n} ימים`);
export const dated = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });
/** The closet has no garment of this type at all. One that is in the wash, or waits for its photo, is not missing. */
export const lacks = (t: Type) => !S.c.garments.some((g) => g.type === t && g.state !== "out");
export const allInWash = (t: Type) => !lacks(t) && !S.c.garments.some((g) => g.type === t && (g.state === "in" || g.state === "waiting"));
export const LACK: Record<Type, string> = { top: "חסרה חולצה", bottom: "חסרים מכנסיים", dress: "חסרה שמלה", outer: "חסר ג'קט", shoes: "חסרות נעליים", hat: "חסר כובע", bag: "חסר תיק" };
const WASHING: Record<Type, [one: string, more: string]> = { top: ["החולצה", "החולצות"], bottom: ["המכנסיים", "המכנסיים"], dress: ["השמלה", "השמלות"], outer: ["הג'קט", "הג'קטים"], shoes: ["הנעליים", "הנעליים"], hat: ["הכובע", "הכובעים"], bag: ["התיק", "התיקים"] };
export const washing = (t: Type) => `${WASHING[t][S.c.garments.filter((g) => g.type === t && g.state === "wash").length > 1 ? 1 : 0]} בכביסה`;
export const typeName = (t: Type) => TYPES[t];
/** What the day has against a garment. It can still be chosen. */
export const noted = (l: Note[]) => (l.length ? `<span class="mts">${l.map((n) => `<span class="mt note">${ic(n === "rain" ? "umbrella" : "sun")}${NOTES[n]}</span>`).join("")}</span>` : "");
/** A tick for what matches and a cross for what doesn't, so colour is never the only sign. */
export function tags(ok: Tag[], no: Tag[] = []) {
  const one = (t: Tag, good: boolean) => `<span class="mt ${good ? "" : "no"}">${ic(good ? "check" : "x")}<span class="sr">${good ? "מתאים:" : "לא מתאים:"} </span>${TAGS[t]}</span>`;
  return ok.length + no.length ? `<span class="mts">${no.map((t) => one(t, false)).join("")}${ok.map((t) => one(t, true)).join("")}</span>` : "";
}
