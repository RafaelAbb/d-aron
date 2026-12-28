# Third-party work in D-Aron

Packages that the server installs keep their own licence files, and what is bundled from them is listed beside the bundle
(`dist/*.LEGAL.txt`). Everything below is what the repository or a running
server uses beyond them.

| What | Where | Terms |
|---|---|---|
| Icons in the style of Lucide, some of its basic shapes the same | `src/site/ui.ts` | ISC, © Lucide Contributors; some shapes from Feather, MIT, © Cole Bemis |
| Sample photos | `demo/`, listed in [demo/SOURCES.md](demo/SOURCES.md) | CC0 1.0 |
| Rubik, the typeface | from the package `@fontsource-variable/rubik`, served by the server; and `assets/Rubik.ttf`, for the pictures that the server draws, with its licence in `assets/Rubik-OFL.txt` | SIL Open Font License 1.1, © The Rubik Project Authors |
| Weather | asked from [Open-Meteo](https://open-meteo.com) while the server runs | data CC BY 4.0; the free service is for noncommercial use |
| ISNet, the model that removes backgrounds | **not in this repository**; `npm run model` downloads it | see below |

## The background model

`scripts/get-model.mjs` downloads `isnet-general-use.onnx` from the releases of
[rembg](https://github.com/danielgatis/rembg) and keeps it only if its SHA-256 is the known one. It is the general-use
model of [DIS](https://github.com/xuebinqin/DIS) (Highly Accurate Dichotomous Image Segmentation, ECCV 2022).

- The code of DIS is under Apache 2.0, and rembg is under MIT. rembg says that models have licences of their own.
- We found no separate licence written for this model's weights. The dataset that DIS publishes with it, DIS5K, is
  offered for noncommercial research and education.
- So we do not pass the file on, and we do not promise that it may be used commercially. For that, ask its authors or put
  another model or service in its place: `Cleaner` in `src/server/closet/cutouts.ts` is the only thing that knows about it.

## Lucide

ISC License. Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other
copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted,
provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
