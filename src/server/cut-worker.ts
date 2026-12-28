// The program that cuts one garment out of one photo. It reads a WebP photo from its input, writes the same photo
// with a clear background to its output, and ends. It opens no file but the model and no network.
import { InferenceSession, Tensor } from "onnxruntime-node";
import sharp from "sharp";

const S = 1024; // the size the model was trained for
const N = S * S;

/** How sure the model is, for each spot, that it belongs to the thing in the photo. */
async function look(model: string, photo: Buffer): Promise<Float32Array> {
  const rgb = await sharp(photo).removeAlpha().resize(S, S, { fit: "fill" }).raw().toBuffer(), input = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) input[c * N + i] = rgb[i * 3 + c]! / 255 - 0.5;
  const session = await InferenceSession.create(model, { executionProviders: ["cpu"], enableCpuMemArena: false, logSeverityLevel: 3 });
  const out = (await session.run({ [session.inputNames[0]!]: new Tensor("float32", input, [1, 3, S, S]) }))[session.outputNames[0]!]!.data as Float32Array;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < N; i++) { const v = out[i]!; if (v < lo) lo = v; if (v > hi) hi = v; }
  return Float32Array.from(out.subarray(0, N), (v) => (v - lo) / (hi - lo || 1));
}

/** The connected parts of what `on` marks: which part each spot is in (from 1), and how large each part is. */
function parts(on: Uint8Array): { of: Int32Array; size: number[] } {
  const of = new Int32Array(N), size = [0], stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (!on[s] || of[s]) continue;
    const id = size.length; let n = 0, top = 0;
    stack[top++] = s; of[s] = id;
    while (top) {
      const i = stack[--top]!, x = i % S; n++;
      for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S]) if (j >= 0 && j < N && on[j] && !of[j]) { of[j] = id; stack[top++] = j; }
    }
    size.push(n);
  }
  return { of, size };
}

/** From how sure the model is to how solid each spot is: small loose bits go, holes inside the garment close, the edge stays soft. */
function solid(sure: Float32Array): Buffer {
  const on = Uint8Array.from(sure, (v) => (v > 0.5 ? 1 : 0)), p = parts(on), most = Math.max(...p.size), keep = p.size.map((n) => n > most * 0.12);
  // What is not part of the garment and is closed in by it, up to a small size, is a hole the model left: a button, a print.
  const off = parts(Uint8Array.from(on, (v) => 1 - v)), edge = new Set<number>();
  for (let i = 0; i < S; i++) for (const j of [i, N - S + i, i * S, i * S + S - 1]) edge.add(off.of[j]!);
  const hole = off.size.map((n, id) => id > 0 && !edge.has(id) && n < N * 0.004);
  const near = new Uint8Array(N); // within a few spots of a part that stays
  for (let i = 0; i < N; i++) if (on[i] && keep[p.of[i]!]) { const x = i % S, y = (i / S) | 0; for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]] as const) { const X = x + dx, Y = y + dy; if (X >= 0 && X < S && Y >= 0 && Y < S) near[Y * S + X] = 1; } }
  const a = Buffer.alloc(N);
  for (let i = 0; i < N; i++) a[i] = hole[off.of[i]!] ? 255 : near[i] ? Math.round(255 * Math.max(0, Math.min(1, (sure[i]! - 0.4) / 0.4))) : 0;
  return a;
}

/** At the edge a spot's colour is half wall or floor, so it is taken from the garment just inside. */
function cleanEdge(px: Buffer, w: number, h: number, reach: number) {
  let known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = px[i * 4 + 3]! > 250 ? 1 : 0;
  for (let k = 0; k < reach; k++) {
    const next = known.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (known[i] || !px[i * 4 + 3]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && known[j]) { r += px[j * 4]!; g += px[j * 4 + 1]!; b += px[j * 4 + 2]!; n++; }
      if (n) { px[i * 4] = r / n; px[i * 4 + 1] = g / n; px[i * 4 + 2] = b / n; next[i] = 1; }
    }
    known = next;
  }
}

sharp.block({ operation: ["VipsForeignLoad"] }); sharp.unblock({ operation: ["VipsForeignLoadWebp"] });
const photo: Buffer[] = [];
for await (const b of process.stdin) photo.push(b as Buffer);
const data = Buffer.concat(photo), { width = 0, height = 0 } = await sharp(data).metadata();
const mask = await sharp(solid(await look(process.argv[2]!, data)), { raw: { width: S, height: S, channels: 1 } }).resize(width, height, { fit: "fill" }).blur(0.6).toColourspace("b-w").raw().toBuffer();
const px = await sharp(data).ensureAlpha().raw().toBuffer();
for (let i = 0; i < width * height; i++) px[i * 4 + 3] = mask[i]!;
cleanEdge(px, width, height, 6);
process.stdout.write(await sharp(px, { raw: { width, height, channels: 4 } }).webp({ quality: 92, alphaQuality: 100, exact: true }).toBuffer(), () => process.exit(0));
