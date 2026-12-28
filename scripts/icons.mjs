// Draws the app's icon (a hanger on a rail) at any size, as a PNG, with no image library.
import { deflateSync } from "node:zlib";

const table = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(t)); return Buffer.concat([len, t, sum]); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, t)));

/** How far a point is from a line between two points. */
const toLine = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
function colour(x, y) { // -1..1 from the middle
  const edge = 0.014, sky = y < 0 ? mix([31, 47, 112], [92, 82, 150], y + 1) : mix([92, 82, 150], [240, 178, 150], y);
  const rail = Math.abs(y + 0.62) - 0.035;
  const r = Math.hypot(x - 0, y + 0.36), hook = Math.min(y < -0.36 || x > 0 ? Math.abs(r - 0.15) : 9, toLine(x, y, 0, -0.21, 0, -0.06)) - 0.035;
  const arms = Math.min(toLine(x, y, 0, -0.06, 0.58, 0.36), toLine(x, y, 0, -0.06, -0.58, 0.36), toLine(x, y, -0.58, 0.36, 0.58, 0.36)) - 0.045;
  return mix([255, 255, 255], sky, Math.min(rail, hook, arms) / edge);
}

export function icon(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1)), S = 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0];
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) colour(((x + (sx + 0.5) / S) / size) * 2 - 1, ((y + (sy + 0.5) / S) / size) * 2 - 1).forEach((v, i) => { sum[i] += v; });
    sum.forEach((v, i) => { raw[y * (size * 3 + 1) + 1 + x * 3 + i] = Math.round(v / (S * S)); });
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
