// One closet's file: the five tables, and nothing that can be worked out from them (when a garment was last worn,
// what it goes with, the season) has a column.
import { openDb, tx, type Db, type Row } from "../kit/db.ts";
import { SLOTS, START_GAPS, type Color, type Garment, type Gaps, type Outfit, type Style, type Type } from "../../core/words.ts";

export interface Photo { garment: string; kind: "original" | "clean"; /** Its name in the closet's photos folder: <garment>-<id>-<width>x<height>.webp */ file: string; shown: boolean; fingerprint: string; date: string; /** Which service removed the background. */ cleaner: string | null }
export interface Preferences { city: string; instructions: string[]; gaps: Gaps }
export interface Worn { person: string; date: string; outfit: Outfit }

const PER_TYPE = SLOTS.map((s) => `${s} TEXT REFERENCES garments(id) ON DELETE SET NULL`).join(", ");
/** Each step brings a file to the next version. A step that was released is never changed; a new one is added. */
const STEPS = [`
  CREATE TABLE garments (id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, subtype TEXT NOT NULL, colors TEXT NOT NULL, pattern TEXT NOT NULL,
    warmth INTEGER NOT NULL, dressiness INTEGER NOT NULL, styles TEXT NOT NULL, state TEXT NOT NULL, rain INTEGER NOT NULL, cut TEXT NOT NULL, note TEXT NOT NULL);
  CREATE TABLE photos (file TEXT PRIMARY KEY, garment TEXT NOT NULL REFERENCES garments(id) ON DELETE CASCADE, kind TEXT NOT NULL, shown INTEGER NOT NULL, fingerprint TEXT NOT NULL, date TEXT NOT NULL, cleaner TEXT);
  CREATE INDEX photos_garment ON photos (garment);
  CREATE TABLE preferences (id INTEGER PRIMARY KEY CHECK (id = 1), city TEXT NOT NULL, instructions TEXT NOT NULL, gaps TEXT NOT NULL);
  CREATE TABLE choices (person TEXT PRIMARY KEY, ${PER_TYPE});
  CREATE TABLE history (person TEXT NOT NULL, date TEXT NOT NULL, ${PER_TYPE}, PRIMARY KEY (person, date));
`];

const list = <T extends string>(v: unknown): T[] => String(v).split(",").filter(Boolean) as T[];
const outfitOf = (r: Row): Outfit => Object.fromEntries(SLOTS.filter((s) => r[s]).map((s) => [s, String(r[s])]));
const garmentOf = (r: Row): Garment => ({ ...(r as unknown as Garment), colors: list<Color>(r.colors), styles: list<Style>(r.styles), rain: !!r.rain });
const photoOf = (r: Row): Photo => ({ ...(r as unknown as Photo), shown: !!r.shown });

export class ClosetStore {
  readonly db: Db;
  private startCity: string;
  /** `startCity`: whose forecast is read until the owner writes a city. */
  constructor(path: string, startCity: string) {
    this.startCity = startCity;
    const db = this.db = openDb(path);
    const at = Number((db.prepare("PRAGMA user_version").get() as Row).user_version);
    if (at > STEPS.length) { db.close(); throw new Error("this closet was written by a newer version of the server"); }
    for (let v = at; v < STEPS.length; v++) tx(db, () => { db.exec(STEPS[v]!); db.exec(`PRAGMA user_version = ${v + 1}`); });
  }
  close() { this.db.close(); }
  private all = (sql: string, ...a: (string | number | null)[]) => this.db.prepare(sql).all(...a) as Row[];
  private one = (sql: string, ...a: (string | number | null)[]) => this.db.prepare(sql).get(...a) as Row | undefined;
  private run = (sql: string, ...a: (string | number | null)[]) => Number(this.db.prepare(sql).run(...a).changes);

  // ----- garments -----
  /** The newest first. */
  garments = (): Garment[] => this.all("SELECT * FROM garments ORDER BY rowid DESC").map(garmentOf);
  garment = (id: string): Garment | null => { const r = this.one("SELECT * FROM garments WHERE id = ?", id); return r ? garmentOf(r) : null; };
  saveGarment(g: Garment) {
    const v = [g.name, g.type, g.subtype, g.colors.join(), g.pattern, g.warmth, g.dressiness, g.styles.join(), g.state, g.rain ? 1 : 0, g.cut, g.note];
    this.run(`INSERT INTO garments (id, name, type, subtype, colors, pattern, warmth, dressiness, styles, state, rain, cut, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, type = excluded.type, subtype = excluded.subtype, colors = excluded.colors, pattern = excluded.pattern, warmth = excluded.warmth, dressiness = excluded.dressiness,
      styles = excluded.styles, state = excluded.state, rain = excluded.rain, cut = excluded.cut, note = excluded.note`, g.id, ...v);
  }
  /** Its photos' rows go with it, and it leaves every choice and day it was in. */
  removeGarment = (id: string): boolean => this.run("DELETE FROM garments WHERE id = ?", id) > 0;
  /** Takes a garment out of the choices: it changed its type, or it is not in the closet any more. */
  unchoose(id: string) { for (const s of SLOTS) this.run(`UPDATE choices SET ${s} = NULL WHERE ${s} = ?`, id); }
  /** Moves a garment that changed its type to its new column in the days it was worn. */
  moveWorn(id: string, from: Type, to: Type) { this.run(`UPDATE history SET ${to} = ${from}, ${from} = NULL WHERE ${from} = ? AND ${to} IS NULL`, id); this.run(`UPDATE history SET ${from} = NULL WHERE ${from} = ?`, id); }

  // ----- photos -----
  photos = (garment?: string): Photo[] => (garment ? this.all("SELECT * FROM photos WHERE garment = ? ORDER BY rowid", garment) : this.all("SELECT * FROM photos ORDER BY rowid")).map(photoOf);
  photo = (file: string): Photo | null => { const r = this.one("SELECT * FROM photos WHERE file = ?", file); return r ? photoOf(r) : null; };
  addPhoto(p: Photo) { this.run("INSERT INTO photos (file, garment, kind, shown, fingerprint, date, cleaner) VALUES (?, ?, ?, ?, ?, ?, ?)", p.file, p.garment, p.kind, p.shown ? 1 : 0, p.fingerprint, p.date, p.cleaner); }
  show(garment: string, kind: Photo["kind"]): boolean { return !!this.one("SELECT 1 x FROM photos WHERE garment = ? AND kind = ?", garment, kind) && this.run("UPDATE photos SET shown = (kind = ?) WHERE garment = ?", kind, garment) > 0; }
  removePhoto = (file: string) => this.run("DELETE FROM photos WHERE file = ?", file);
  givePhotos = (from: string, to: string) => this.run("UPDATE photos SET garment = ? WHERE garment = ?", to, from);

  // ----- preferences: one row -----
  preferences(): Preferences {
    const r = this.one("SELECT * FROM preferences");
    return r ? { city: String(r.city), instructions: String(r.instructions).split("\n").filter(Boolean), gaps: { ...START_GAPS, ...(JSON.parse(String(r.gaps)) as Partial<Gaps>) } } : { city: this.startCity, instructions: [], gaps: { ...START_GAPS } };
  }
  setPreferences(p: Preferences) { this.run("INSERT INTO preferences VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET city = excluded.city, instructions = excluded.instructions, gaps = excluded.gaps", p.city, p.instructions.join("\n"), JSON.stringify(p.gaps)); }

  // ----- the choice: one row for each person -----
  choice = (person: string): Outfit => { const r = this.one("SELECT * FROM choices WHERE person = ?", person); return r ? outfitOf(r) : {}; };
  setChoice(person: string, o: Outfit) { this.run(`INSERT INTO choices (person, ${SLOTS.join()}) VALUES (?, ${SLOTS.map(() => "?").join()}) ON CONFLICT(person) DO UPDATE SET ${SLOTS.map((s) => `${s} = excluded.${s}`).join()}`, person, ...SLOTS.map((s) => o[s] ?? null)); }

  // ----- what was worn: one row for each person and day -----
  /** The newest first. A day whose garments were all deleted is not shown. */
  history = (person: string, limit = 30): Worn[] => this.all(`SELECT * FROM history WHERE person = ? AND COALESCE(${SLOTS.join()}) IS NOT NULL ORDER BY date DESC LIMIT ?`, person, limit).map((r) => ({ person, date: String(r.date), outfit: outfitOf(r) }));
  setWorn(w: Worn) { this.run(`INSERT INTO history (person, date, ${SLOTS.join()}) VALUES (?, ?, ${SLOTS.map(() => "?").join()}) ON CONFLICT(person, date) DO UPDATE SET ${SLOTS.map((s) => `${s} = excluded.${s}`).join()}`, w.person, w.date, ...SLOTS.map((s) => w.outfit[s] ?? null)); }
  removeWorn = (person: string, date: string): boolean => this.run("DELETE FROM history WHERE person = ? AND date = ?", person, date) > 0;
  /** The last day each garment was worn, by anyone. */
  lastWorn(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of this.all(SLOTS.map((s) => `SELECT ${s} AS id, MAX(date) AS date FROM history WHERE ${s} IS NOT NULL GROUP BY ${s}`).join(" UNION ALL "))) { const id = String(r.id), d = String(r.date); if (!(out[id]! >= d)) out[id] = d; }
    return out;
  }
  tx = <T>(fn: () => T): T => tx(this.db, fn);
}
