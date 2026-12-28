// Brings the model that removes backgrounds (170 MB) into model/, once, and checks that it is the file we know.
// It is not part of this repository: see THIRD_PARTY_NOTICES.md for where it comes from and on what terms.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const FROM = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx";
const SHA256 = "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a";
const dir = fileURLToPath(new URL("../model/", import.meta.url)), file = `${dir}isnet-general-use.onnx`;
const sum = async (f) => { const h = createHash("sha256"); await pipeline(createReadStream(f), h); return h.digest("hex"); };

if (existsSync(file) && (await sum(file)) === SHA256) console.log("the model is already here");
else {
  mkdirSync(dir, { recursive: true });
  const r = await fetch(FROM);
  if (!r.ok || !r.body) throw new Error(`the model did not download: ${r.status}`);
  await pipeline(Readable.fromWeb(r.body), createWriteStream(`${file}.part`));
  if ((await sum(`${file}.part`)) !== SHA256) { rmSync(`${file}.part`); throw new Error("the model that arrived is not the one we know, and was not kept"); }
  renameSync(`${file}.part`, file);
  console.log("the model is in model/");
}
