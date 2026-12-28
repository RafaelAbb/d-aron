// What may be done in a closet, for people and agents alike: the site's API and the agents' tools both call this
// file, so no caller goes round a rule. Who may call what is decided before it, by the door they came through.
import { Refused } from "../kit/accounts.ts";
import { nowIso, shortId } from "../kit/db.ts";
import { autoName, families, isExact } from "../../core/color.ts";
import { daysBetween, SLOTS, SUBTYPES, type Color, type Day, type Garment, type Outfit, type Type } from "../../core/words.ts";
import { isWhole, type Rules } from "../../core/match.ts";
import type { Cutout, Cutouts } from "./cutouts.ts";
import { difference, fingerprint, sizeOf, type Fix, type PhotoFolder, type Picture } from "./photos.ts";
import type { ClosetStore, Photo, Preferences } from "./store.ts";

export type Details = Omit<Garment, "id" | "state">;
export interface Shown { file: string; width: number; height: number }
/** A garment as everyone gets it: with its photos and with what is worked out. */
export interface GarmentView extends Garment { photo: (Shown & { kind: Photo["kind"] }) | null; original: Shown | null; clean: Shown | null; added: string | null; lastWorn: string | null; daysSinceWorn: number | null }
export interface Alike { id: string; name: string }

export const LIMITS = { garments: 1500, instructions: 40, instruction: 200 } as const;
/** Photos of one garment, turned and lit differently, differ in up to about this many of 256 spots (docs/matching.md). */
const ALIKE = 104;

export class Closet {
  readonly store: ClosetStore;
  private folder: PhotoFolder;
  private cuts: Cutouts;
  private today: () => string;
  constructor(o: { store: ClosetStore; folder: PhotoFolder; cutouts: Cutouts; today: () => string }) { this.store = o.store; this.folder = o.folder; this.cuts = o.cutouts; this.today = o.today; }

  // ----- looking -----
  private view(g: Garment, photos: Photo[], last: Record<string, string>): GarmentView {
    const shown = (p?: Photo): Shown | null => { if (!p) return null; const [width, height] = sizeOf(p.file); return { file: p.file, width, height }; };
    const original = photos.find((p) => p.kind === "original"), clean = photos.find((p) => p.kind === "clean"), now = photos.find((p) => p.shown);
    const worn = last[g.id] ?? null;
    return { ...g, photo: now ? { ...shown(now)!, kind: now.kind } : null, original: shown(original), clean: shown(clean), added: photos[0]?.date.slice(0, 10) ?? null, lastWorn: worn, daysSinceWorn: worn ? Math.max(0, daysBetween(worn, this.today())) : null };
  }
  garments(): GarmentView[] {
    const last = this.store.lastWorn(), photos = new Map<string, Photo[]>();
    for (const p of this.store.photos()) photos.set(p.garment, [...(photos.get(p.garment) ?? []), p]);
    return this.store.garments().map((g) => this.view(g, photos.get(g.id) ?? [], last));
  }
  garment(id: string): GarmentView { return this.view(this.need(id), this.store.photos(id), this.store.lastWorn()); }
  private need(id: string): Garment { const g = this.store.garment(id); if (!g) throw new Refused("אין בגד כזה בארון", 404); return g; }
  /** What the matching rules need to know on this day. */
  rules(day: Day | null): Rules {
    const worn = Object.fromEntries(Object.entries(this.store.lastWorn()).map(([id, d]) => [id, Math.max(0, daysBetween(d, this.today()))]));
    return { day, gaps: this.store.preferences().gaps, worn };
  }

  // ----- garments -----
  private checked(d: Details): Details {
    if (d.subtype && !Object.hasOwn(SUBTYPES[d.type], d.subtype)) throw new Refused(`תת־הסוג לא מתאים לסוג. אפשר: ${Object.keys(SUBTYPES[d.type]).join(", ")}`, 422);
    return { ...d, colors: [...new Set(d.colors.map((c) => c.toLowerCase() as Color))], styles: [...new Set(d.styles)], name: d.name.trim() || autoName(d), note: d.note.trim() };
  }
  /** A new garment, waiting for its photo and for someone's yes. */
  add(d: Details): GarmentView {
    if (this.store.garments().length >= LIMITS.garments) throw new Refused(`בארון כבר יש ${LIMITS.garments} בגדים, וזה הכי הרבה`, 409);
    const g: Garment = { ...this.checked(d), id: shortId(), state: "waiting" };
    this.store.saveGarment(g);
    return this.garment(g.id);
  }
  change(id: string, set: Partial<Details & Pick<Garment, "state">>): GarmentView {
    const old = this.need(id), type = set.type ?? old.type;
    if (set.state && set.state !== "waiting" && old.state === "waiting" && !this.store.photos(id).length) throw new Refused("קודם צריך תמונה לבגד הזה", 409);
    if (set.state === "waiting" && old.state !== "waiting") throw new Refused("הבגד כבר בארון", 409);
    // A subtype belongs to its type: with a new type and no new subtype, the old one goes.
    const next: Garment = { ...old, ...this.checked({ ...old, ...(set.name === undefined && old.name === autoName(old) ? { name: "" } : {}), ...set, type, subtype: set.subtype ?? (type === old.type ? old.subtype : "") }), id, state: set.state ?? old.state };
    this.store.tx(() => {
      this.store.saveGarment(next);
      if (type !== old.type) { this.store.unchoose(id); this.store.moveWorn(id, old.type, type); }
      if (next.state === "out") this.store.unchoose(id);
    });
    return this.garment(id);
  }
  /** For good: the garment, its photos, and its place in the choice and in the days it was worn. */
  remove(id: string) {
    this.need(id);
    const files = this.store.photos(id).map((p) => p.file);
    this.store.removeGarment(id);
    for (const f of files) this.folder.remove(f);
  }

  // ----- photos -----
  photo(file: string): Buffer { if (!this.store.photo(file)) throw new Refused("אין תמונה כזו", 404); return this.folder.read(file); }
  /** Puts a garment's new photos in the place of its old ones: all of them or none. */
  private async keep(id: string, kinds: Photo["kind"][], pictures: { kind: Photo["kind"]; pic: Picture; cleaner: string | null }[], may?: () => void) {
    const rows = await Promise.all(pictures.map(async (p) => ({ ...p, mark: await fingerprint(p.pic.data) })));
    this.need(id); // it may have been deleted while its photo was being cleaned
    may?.();
    const old = this.store.photos(id).filter((p) => kinds.includes(p.kind)).map((p) => p.file), made: string[] = [];
    try {
      for (const r of rows) made.push(this.folder.keep(id, r.pic));
      this.store.tx(() => {
        for (const f of old) this.store.removePhoto(f);
        rows.forEach((r, i) => this.store.addPhoto({ file: made[i]!, garment: id, kind: r.kind, shown: false, fingerprint: r.mark, date: nowIso(), cleaner: r.cleaner }));
        this.store.show(id, rows.some((r) => r.kind === "clean") ? "clean" : "original");
      });
    } catch (e) { for (const f of made) this.folder.remove(f); throw e; }
    for (const f of old) this.folder.remove(f);
  }
  /** A photo is sent only for a garment that waits. The photo of one that is in the closet is replaced by merging, so the old one stays until someone says yes. */
  takesPhoto(id: string) { if (this.need(id).state !== "waiting") throw new Refused("הבגד כבר בארון. את התמונה שלו מחליפים באתר", 409); }
  /** Keeps a garment's new photo and cleans it. When the cleaning fails the photo is kept, and `problem` says why. `may` is asked again at the end: whoever sent it may have been stopped meanwhile. */
  async setPhoto(id: string, bytes: Buffer, by = "", may?: () => void): Promise<{ garment: GarmentView; box: Cutout["box"] | null; problem: string | null; alike: Alike[] }> {
    this.takesPhoto(id);
    const photo = await this.cuts.read(bytes);
    let cut: Cutout | null = null, problem: string | null = null;
    try { cut = await this.cuts.cut(photo, { who: by }); } catch (e) { if (!(e instanceof Refused)) throw e; problem = e.message; }
    await this.keep(id, ["original", "clean"], [{ kind: "original", pic: photo, cleaner: null }, ...(cut ? [{ kind: "clean" as const, pic: cut, cleaner: cut.cleaner }] : [])], may);
    return { garment: this.garment(id), box: cut?.box ?? null, problem, alike: this.alike(id) };
  }
  /** Cleans the original again: straightened, or only a part of it. */
  async cleanAgain(id: string, fix: Fix, by = ""): Promise<{ garment: GarmentView; box: Cutout["box"] }> {
    this.need(id);
    const o = this.store.photos(id).find((p) => p.kind === "original");
    if (!o) throw new Refused("אין לבגד הזה תמונה מקורית", 409);
    const [width, height] = sizeOf(o.file), cut = await this.cuts.cut({ data: this.folder.read(o.file), width, height }, { fix, who: by });
    if (!this.store.photo(o.file)) throw new Refused("התמונה הוחלפה בינתיים", 409);
    await this.keep(id, ["clean"], [{ kind: "clean", pic: cut, cleaner: cut.cleaner }]);
    return { garment: this.garment(id), box: cut.box };
  }
  show(id: string, kind: Photo["kind"]): GarmentView { this.need(id); if (!this.store.show(id, kind)) throw new Refused("אין לבגד הזה תמונה כזו", 409); return this.garment(id); }

  // ----- the same garment twice -----
  /** Garments that may be this one: the same type and a colour in common, with a photo that looks alike or every detail the same (a new photo of it that was left without a yes). Only ever a question. */
  alike(id: string): Alike[] {
    const g = this.need(id), mark = (x: string) => { const p = this.store.photos(x); return (p.find((y) => y.kind === "clean") ?? p[0])?.fingerprint; }, mine = mark(id);
    if (!mine) return [];
    const said = (x: Garment) => JSON.stringify([x.name, x.subtype, x.colors, x.pattern, x.warmth, x.dressiness, x.styles, x.rain, x.cut, x.note]);
    return this.store.garments().filter((o) => o.id !== id && o.state !== "waiting" && o.state !== "out" && o.type === g.type && families(o.colors).some((c) => families(g.colors).includes(c)))
      .map((o) => ({ id: o.id, name: o.name, by: said(o) === said(g) ? 0 : difference(mine, mark(o.id) ?? "") })).filter((o) => o.by <= ALIKE).sort((a, b) => a.by - b.by).slice(0, 3).map(({ id: i, name }) => ({ id: i, name }));
  }
  /** "It is the same garment": the new photos replace the old ones, and the new garment, which was only waiting, goes. */
  merge(from: string, into: string): GarmentView {
    const a = this.need(from), b = this.need(into);
    if (a.state !== "waiting") throw new Refused("אפשר לאחד רק בגד שעוד מחכה לאישור", 409);
    if (from === into || a.type !== b.type) throw new Refused("אלה לא אותו סוג בגד", 409);
    if (!this.store.photos(from).length) throw new Refused("אין לבגד החדש תמונה", 409);
    const old = this.store.photos(into).map((p) => p.file);
    if (b.state === "waiting") throw new Refused("הבגד השני עוד מחכה לאישור", 409);
    this.store.tx(() => { for (const f of old) this.store.removePhoto(f); this.store.givePhotos(from, into); this.store.removeGarment(from); });
    for (const f of old) this.folder.remove(f);
    return this.garment(into);
  }

  // ----- a garment that comes through an agent: whoever sent it asked for it, so it goes straight in -----
  /** Adds a garment with its photo. When one like it is already there, nothing is kept and the answer is that question, unless `sure`. */
  async addWhole(d: Details, bytes: Buffer, sure: boolean, by = "", may?: () => void): Promise<{ garment: GarmentView | null; problem: string | null; alike: Alike[] }> {
    const g = this.add(d);
    try {
      const r = await this.setPhoto(g.id, bytes, by, may);
      if (r.alike.length && !sure) { this.remove(g.id); return { garment: null, problem: null, alike: r.alike }; }
      return { garment: this.change(g.id, { state: "in" }), problem: r.problem, alike: [] };
    } catch (e) { if (this.store.garment(g.id)) this.remove(g.id); throw e; }
  }
  /** The photo that was still missing. One that looks like another garment waits for a person. */
  async photoLater(id: string, bytes: Buffer, by = "", may?: () => void): Promise<{ garment: GarmentView; problem: string | null; alike: Alike[] }> {
    const r = await this.setPhoto(id, bytes, by, may);
    return r.garment.state === "waiting" && !r.alike.length ? { ...r, garment: this.change(id, { state: "in" }) } : r;
  }

  // ----- preferences -----
  setPreferences(p: { city?: string; instructions?: string[]; gaps?: Partial<Preferences["gaps"]> }): Preferences {
    const old = this.store.preferences(), lines = (p.instructions ?? old.instructions).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    this.store.setPreferences({ city: p.city?.trim() || old.city, instructions: lines, gaps: { ...old.gaps, ...p.gaps } });
    return this.store.preferences();
  }

  // ----- the choice and the days -----
  /** Every garment is in the closet, in the place of its own type, and a dress is not worn with a top or a bottom. */
  private outfit(o: Outfit): Outfit {
    for (const s of SLOTS) {
      const id = o[s];
      if (!id) continue;
      const g = this.need(id);
      if (g.type !== s) throw new Refused(`${g.name}: הבגד הזה לא מהסוג ${s}`, 422);
      if (g.state === "waiting") throw new Refused(`${g.name}: הבגד עוד מחכה לאישור`, 409);
      if (g.state === "out") throw new Refused(`${g.name}: הבגד יצא מהארון`, 409);
    }
    if (o.dress && (o.top || o.bottom)) throw new Refused("שמלה באה במקום חולצה ומכנסיים, לא יחד איתם", 422);
    return Object.fromEntries(SLOTS.filter((s) => o[s]).map((s) => [s, o[s]]));
  }
  /** The days that were worn in the last `days` days. */
  history(person: string, days: number) { return this.store.history(person, days).filter((h) => daysBetween(h.date, this.today()) < days); }
  choose(person: string, o: Outfit): Outfit { this.store.setChoice(person, this.outfit(o)); return this.store.choice(person); }
  /** Writes what was worn on a day: today, or a day that passed. The same day again replaces what was written. */
  wore(person: string, o: Outfit, date = this.today()) {
    if (Number.isNaN(Date.parse(date)) || date > this.today() || date < "2000-01-01") throw new Refused("אפשר לרשום רק את היום, או יום שעבר", 422);
    const outfit = this.outfit(o);
    if (!isWhole(outfit)) throw new Refused("הסט לא שלם: צריך חולצה ומכנסיים או שמלה, ונעליים", 422);
    this.store.setWorn({ person, date, outfit });
    return { date, outfit };
  }
}

/** One line of text about a garment, for an agent that reads before it looks. */
export const inWords = (g: GarmentView) => ({
  id: g.id, name: g.name, type: g.type as Type, ...(g.subtype ? { subtype: g.subtype } : {}), colors: g.colors, ...(g.colors.some(isExact) ? { colorsCountAs: families(g.colors) } : {}), pattern: g.pattern, warmth: g.warmth, dressiness: g.dressiness, styles: g.styles, state: g.state,
  ...(g.rain ? { goodForRain: true } : {}), ...(g.cut ? { cut: g.cut } : {}), ...(g.note ? { note: g.note } : {}), daysSinceWorn: g.daysSinceWorn, hasPhoto: !!g.photo,
});
