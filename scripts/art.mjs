// Draws, while building, the parts that every picture of a set shares: the light, the rail, a hanger and the signs of
// the weather. The running server opens photos only, so nothing of this is drawn there.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { icon } from "./icons.mjs";

const svg = (w, h, inside) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inside}</svg>`)).png({ compressionLevel: 9 }).toBuffer();
const sign = (inside) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inside}</svg>`)).png().toBuffer();
const cloud = 'M7 16.5a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17 9.6a3.5 3.5 0 0 1 .3 6.9z';
export async function art(root, out) {
  mkdirSync(out, { recursive: true });
  const parts = {
    ground: await svg(1080, 1600, `<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9d5f6"/><stop offset=".4" stop-color="#dfe6f5"/><stop offset=".76" stop-color="#fae3d3"/><stop offset="1" stop-color="#f6ccb4"/></linearGradient><radialGradient id="b" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="1080" height="1600" fill="url(#a)"/><ellipse cx="540" cy="760" rx="640" ry="520" fill="url(#b)"/>`),
    rail: await svg(1080, 60, '<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6fb"/><stop offset=".45" stop-color="#a9b3c9"/><stop offset=".7" stop-color="#7c88a6"/><stop offset="1" stop-color="#c4cce0"/></linearGradient><filter id="s" x="-5%" y="-100%" width="110%" height="500%"><feGaussianBlur stdDeviation="9"/></filter></defs><rect y="14" width="1080" height="14" fill="#4a5b8c" opacity=".35" filter="url(#s)"/><rect width="1080" height="16" fill="url(#a)"/>'),
    hook: await svg(87, 125, '<path transform="scale(1.7333)" d="M25 72V36c0-7 9-8 9-17a9 9 0 0 0-18 0" fill="none" stroke="#5c6884" stroke-width="2.6" stroke-linecap="round"/>'),
    sun: await sign('<g stroke="#c9780f"><circle cx="12" cy="12" r="4.2" fill="#f5b83d"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/></g>'),
    moon: await sign('<path d="M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7z" fill="#c9d2f2" stroke="#4a5a96"/>'),
    maybe: await sign(`<path d="${cloud}" fill="#fff" stroke="#5c6884"/>`),
    rain: await sign(`<path d="${cloud}" fill="#fff" stroke="#5c6884"/><path d="M8.5 19l-.9 2.2M12.3 19l-.9 2.2M16.1 19l-.9 2.2" stroke="#2f55d4"/>`),
    logo: icon(192),
  };
  for (const [name, png] of Object.entries(parts)) writeFileSync(`${out}/${name}.png`, png);
  copyFileSync(`${root}assets/Rubik.ttf`, `${out}/Rubik.ttf`);
}
