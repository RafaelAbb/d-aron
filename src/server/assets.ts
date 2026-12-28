// The site's files, read once at start: script and style under a name that changes with their content, so phones
// may keep them for good.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = { "site.js": "text/javascript; charset=utf-8", "site.css": "text/css; charset=utf-8", "rubik-hebrew-wght-normal.woff2": "font/woff2", "rubik-latin-wght-normal.woff2": "font/woff2" } as const;
export interface Asset { body: Buffer; type: string }

export function loadAssets(dir: string) {
  const files = new Map<string, Asset>(), hash = createHash("sha256");
  for (const [name, type] of Object.entries(FILES)) {
    if (!existsSync(join(dir, name))) throw new Error(`missing ${name} in ${dir}: run npm run build`);
    const body = readFileSync(join(dir, name));
    hash.update(name).update(body);
    files.set(name, { body, type });
  }
  const version = hash.digest("hex").slice(0, 12), base = `/assets/${version}`;
  const icons = new Map<string, Asset>([180, 192, 512].map((n) => [`/icon-${n}.png`, { body: readFileSync(join(dir, `icon-${n}.png`)), type: "image/png" }]));
  // One page for the whole site: the script fills it by its address.
  const page = `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><title>D-Aron</title><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex">
<meta name="theme-color" content="#c3daf6" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0b1130" media="(prefers-color-scheme: dark)">
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-180.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="D-Aron">
<link rel="stylesheet" href="${base}/site.css"></head>
<body><div id="app"><div id="sky"></div><main id="v" tabindex="-1"><h1>D-Aron</h1><p class="mut">הארון נפתח…</p></main><nav aria-label="תפריט ראשי" hidden><div id="n"></div></nav></div>
<div id="ptr" aria-hidden="true"></div><div id="veil"></div>
<div id="sheet" role="dialog" aria-modal="true" aria-labelledby="st" inert><div id="grab"><i></i><div><h2 id="st" tabindex="-1"></h2><button id="x" aria-label="סגירה"></button></div></div><div id="in"></div></div>
<div id="toast" role="status" aria-live="polite"></div><input type="file" id="pick" accept="image/jpeg,image/png,image/webp" hidden>
<script type="module" src="${base}/site.js"></script></body></html>`;
  const manifest = JSON.stringify({ name: "D-Aron", short_name: "D-Aron", lang: "he", dir: "rtl", start_url: "/", scope: "/", display: "standalone", background_color: "#dfe6f5", theme_color: "#1f2f70", icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose: "any maskable" })) });
  return { version, files, icons, page, manifest };
}
export type Assets = ReturnType<typeof loadAssets>;
