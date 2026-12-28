// A photo from its first byte to its place on the disk. Whatever arrives is opened, checked and drawn again, so
// what is kept holds only the picture: no place, no phone, no date, and nothing hidden behind it.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp, { type Sharp } from "sharp";
import { Refused } from "../kit/accounts.ts";
import { shortId } from "../kit/db.ts";

sharp.cache(false); // photos are private: none stays in the library's memory after its work
sharp.concurrency(1);

export const PHOTO_LIMITS = { bytes: 15 * 1024 * 1024, pixels: 50_000_000, least: 200, side: 1600, shownSide: 1000 } as const;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const FORMATS = new Set(["jpeg", "png", "webp"]);
/** Where the cut-out was in the photo, as parts of its width and height: left, top, width, height. */
export type Box = [number, number, number, number];
export interface Fix { /** Turned clockwise, in degrees. */ turn?: number; /** The part to keep, as parts of the photo. */ crop?: Box }
export interface Picture { data: Buffer; width: number; height: number }

const open = (data: Buffer) => sharp(data, { limitInputPixels: PHOTO_LIMITS.pixels, failOn: "error", pages: 1 });
const webp = async (s: Sharp, quality: number): Promise<Picture> => { const { data, info } = await s.webp({ quality, alphaQuality: 90 }).toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height }; };

const isPhoto = (d: Buffer) => (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) || d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || (d.toString("latin1", 0, 4) === "RIFF" && d.toString("latin1", 8, 12) === "WEBP");
/** For the running server: the library then opens these three formats and no other, whatever a file says it is. */
export function onlyPhotos() { sharp.block({ operation: ["VipsForeignLoad"] }); sharp.unblock({ operation: ["VipsForeignLoadJpeg", "VipsForeignLoadPng", "VipsForeignLoadWebp"] }); }

/** Opens what someone sent as a photo. Turned upright, without its hidden details, no larger than needed. */
export async function readPhoto(data: Buffer): Promise<Picture> {
  if (!data.length) throw new Refused("לא הגיעה תמונה", 400);
  if (data.length > PHOTO_LIMITS.bytes) throw new Refused("התמונה גדולה מדי: עד 15 מגה־בייט", 413);
  // By its first bytes, before anything opens it: the library also reads formats that can do much more than hold a photo.
  if (!isPhoto(data)) throw new Refused("אפשר לשלוח JPEG, PNG או WebP", 415);
  let m;
  try { m = await sharp(data, { limitInputPixels: false }).metadata(); } // only what is written at its start: nothing is unpacked yet
  catch { throw new Refused("הקובץ הזה הוא לא תמונה שאפשר לפתוח", 422); }
  if (!FORMATS.has(m.format)) throw new Refused("אפשר לשלוח JPEG, PNG או WebP", 415);
  if (m.width * m.height > PHOTO_LIMITS.pixels) throw new Refused("בתמונה יש יותר מדי נקודות: עד 50 מיליון", 413);
  if (Math.min(m.width, m.height) < PHOTO_LIMITS.least) throw new Refused(`התמונה קטנה מדי: לפחות ${PHOTO_LIMITS.least} נקודות בכל צד`, 422);
  try { return await webp(open(data).autoOrient().flatten({ background: "#ffffff" }).resize({ width: PHOTO_LIMITS.side, height: PHOTO_LIMITS.side, fit: "inside", withoutEnlargement: true }), 88); }
  catch { throw new Refused("התמונה פגומה ולא נפתחת עד הסוף", 422); }
}

/** From a cut-out in the photo's own frame to the picture that hangs in the closet: straightened, cropped and trimmed. */
export async function finishCutout(cut: Buffer, fix: Fix = {}): Promise<Picture & { box: Box }> {
  const { data, info } = await open(cut).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, raw = { raw: { width: W, height: H, channels: 4 as const } };
  let s = sharp(data, raw);
  if (fix.turn) {
    // Turned around its middle and put back in the same frame, as the page showed it.
    const t = await s.rotate(fix.turn, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).raw().toBuffer({ resolveWithObject: true });
    s = sharp(t.data, { raw: { width: t.info.width, height: t.info.height, channels: 4 } }).extract({ left: Math.max(0, Math.floor((t.info.width - W) / 2)), top: Math.max(0, Math.floor((t.info.height - H) / 2)), width: Math.min(W, t.info.width), height: Math.min(H, t.info.height) });
  }
  const px = await s.raw().toBuffer({ resolveWithObject: true }), w = px.info.width, h = px.info.height, [cx, cy, cw, ch] = fix.crop ?? [0, 0, 1, 1];
  const x0 = Math.round(cx * w), y0 = Math.round(cy * h), x1 = Math.min(w, Math.round((cx + cw) * w)), y1 = Math.min(h, Math.round((cy + ch) * h));
  let l = w, t = h, r = -1, b = -1;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (px.data[(y * w + x) * 4 + 3]! > 10) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
  if (r - l < 20 || b - t < 20) throw new Refused("לא נמצא בגד בתמונה. נסו לצלם על רקע חלק, או להשאיר את המקור", 422);
  const width = r - l + 1, height = b - t + 1;
  const pic = await webp(sharp(px.data, { raw: { width: w, height: h, channels: 4 } }).extract({ left: l, top: t, width, height }).resize({ width: PHOTO_LIMITS.shownSide, height: PHOTO_LIMITS.shownSide, fit: "inside", withoutEnlargement: true }), 88);
  return { ...pic, box: [l / w, t / h, width / w, height / h] };
}

// ----- the closet's photos folder -----
const FILE = /^[a-f0-9]{12}-[a-f0-9]{12}-\d{1,5}x\d{1,5}\.webp$/;
export const isPhotoFile = (s: string) => FILE.test(s);
/** A photo's width and height, which its name carries. */
export const sizeOf = (file: string): [number, number] => { const m = /-(\d+)x(\d+)\./.exec(file)!; return [Number(m[1]), Number(m[2])]; };
export function photoFolder(dir: string) {
  const at = (file: string) => { if (!isPhotoFile(file)) throw new Refused("אין תמונה כזו", 404); return join(dir, file); };
  return {
    /** Written beside and then renamed, so a file is whole or not there, and once it is there it never changes. */
    keep(garment: string, p: Picture): string {
      mkdirSync(dir, { recursive: true });
      const file = `${garment}-${shortId()}-${p.width}x${p.height}.webp`, to = at(file);
      writeFileSync(`${to}.part`, p.data, { mode: 0o600 });
      renameSync(`${to}.part`, to);
      return file;
    },
    read(file: string): Buffer { try { return readFileSync(at(file)); } catch { throw new Refused("אין תמונה כזו", 404); } },
    remove(file: string) { rmSync(at(file), { force: true }); },
  };
}
export type PhotoFolder = ReturnType<typeof photoFolder>;

// ----- seeing that two photos are of one garment -----
const GRID = 16;
/** A short code of how a picture looks: 256 bits, each says whether a spot is brighter than the one beside it. */
export async function fingerprint(data: Buffer): Promise<string> {
  const px = await open(data).flatten({ background: "#808080" }).greyscale().resize(GRID + 1, GRID, { fit: "fill" }).raw().toBuffer();
  let out = "";
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x += 4) { let n = 0; for (let k = 0; k < 4; k++) n = n * 2 + (px[y * (GRID + 1) + x + k]! < px[y * (GRID + 1) + x + k + 1]! ? 1 : 0); out += n.toString(16); }
  return out;
}
/** In how many of the 256 spots two codes differ. */
export function difference(a: string, b: string): number {
  if (a.length !== b.length) return 256;
  let n = 0;
  for (let i = 0; i < a.length; i++) { let x = parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16); while (x) { n += x & 1; x >>= 1; } }
  return n;
}

/** Several garments side by side on a light ground, as one picture for an agent's eyes. */
export async function contactSheet(pictures: Buffer[]): Promise<Buffer> {
  const W = 260, H = 340, PAD = 14;
  const cells = await Promise.all(pictures.map((p) => open(p).resize({ width: W, height: H, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()));
  return sharp({ create: { width: cells.length * (W + PAD) + PAD, height: H + 2 * PAD, channels: 3, background: "#f4f3f0" } }).composite(cells.map((input, i) => ({ input, left: PAD + i * (W + PAD), top: PAD }))).jpeg({ quality: 82 }).toBuffer();
}
