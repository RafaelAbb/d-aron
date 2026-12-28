// Removing the background, in one place for the site, the agents' tools and POST /api/v1/cutouts. Which service
// does the cutting is behind `Cleaner`: replacing it changes this file's `isnet` for another function and nothing else.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { Refused } from "../kit/accounts.ts";
import { kind, log } from "../kit/log.ts";
import { finishCutout, readPhoto, type Box, type Fix, type Picture } from "./photos.ts";

export interface Cleaner {
  /** Kept with every photo it cleaned. */
  name: string;
  /** Takes a WebP photo; gives the same photo, in the same size, with nothing where the background was. */
  cut(photo: Buffer, signal: AbortSignal): Promise<Buffer>;
}
export interface Cutout extends Picture { box: Box; cleaner: string }
/** A refusal that also says when to come back. */
export class Busy extends Refused { retryAfter: number; constructor(message: string, status: number, retryAfter: number) { super(message, status); this.retryAfter = retryAfter; } }

export interface CutoutLimits { /** For one photo, from its turn. */ ms: number; memoryMb: number; /** Photos in line, for everyone together. */ waiting: number; /** Of them, one person's. */ each: number }
const LIMITS: CutoutLimits = { ms: 60_000, memoryMb: 1800, waiting: 8, each: 3 };

/** Our own cleaning: the ISNet model, in a small program of its own for each photo, so its memory is given back at the end. */
export function isnet(o: { worker: string; model: string; memoryMb?: number }): Cleaner {
  return {
    name: "isnet",
    cut: (photo, signal) => new Promise<Buffer>((done, fail) => {
      if (!existsSync(o.model)) return fail(new Refused("ניקוי הרקע לא מותקן בשרת הזה", 503));
      // Only what it needs: none of the server's settings or keys, and the model's library told to record nothing about its use.
      const p = spawn(process.execPath, ["--max-old-space-size=512", o.worker, o.model], { env: { PATH: process.env.PATH ?? "", NODE_ENV: "production", ORT_DISABLE_TELEMETRY: "1", HOME: "/nonexistent" }, stdio: ["pipe", "pipe", "ignore"] });
      const out: Buffer[] = [];
      let stopped: Refused | null = null;
      const stop = (why: Refused) => { stopped ??= why; p.kill("SIGKILL"); };
      const most = o.memoryMb ?? LIMITS.memoryMb;
      const watch = setInterval(() => {
        try { const kb = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p.pid}/status`, "utf8"))?.[1] ?? 0); if (kb / 1024 > most) stop(new Refused("הניקוי דרש יותר מדי זיכרון ונעצר", 503)); } catch { /* it ended, or this machine has no /proc */ }
      }, 100);
      const late = () => stop(new Refused("הניקוי לקח יותר מדי זמן ונעצר", 504));
      signal.addEventListener("abort", late, { once: true });
      p.stdout.on("data", (b: Buffer) => out.push(b));
      p.stdin.on("error", () => { /* it ended before it read the photo; "close" says so */ });
      const end = () => { clearInterval(watch); signal.removeEventListener("abort", late); };
      p.on("error", (e) => { end(); fail(e); });
      p.on("close", (code) => { end(); if (stopped) fail(stopped); else if (code !== 0) fail(new Error(`the cleaning program ended with ${code}`)); else done(Buffer.concat(out)); });
      p.stdin.end(photo);
    }),
  };
}

/** One photo at a time: the model fills one processor and most of a small server's memory. */
export function cutouts(cleaner: Cleaner, limits: Partial<CutoutLimits> = {}) {
  const max = { ...LIMITS, ...limits };
  let last: Promise<unknown> = Promise.resolve(), opening: Promise<unknown> = Promise.resolve();
  const line: string[] = [];
  const inTurn = <T>(who: string, fn: () => Promise<T>): Promise<T> => {
    if (line.length >= max.waiting || (who && line.filter((x) => x === who).length >= max.each)) throw new Busy("יש עכשיו הרבה תמונות בתור. נסו שוב בעוד רגע", 503, 15);
    line.push(who);
    const r = last.then(fn, fn).finally(() => { line.splice(line.indexOf(who), 1); });
    last = r.catch(() => undefined);
    return r;
  };
  /** Ends the wait at the time limit, also for a service that does not listen to its signal. */
  const within = (work: Promise<Buffer>, signal: AbortSignal) => new Promise<Buffer>((done, fail) => {
    signal.addEventListener("abort", () => setTimeout(() => fail(new Refused("הניקוי לקח יותר מדי זמן ונעצר", 504)), 500), { once: true });
    work.then(done, fail);
  });
  return {
    name: cleaner.name,
    /** Cuts a photo that `read` has checked. `who`: whose turn in the line it takes. */
    async cut(photo: Picture, o: { fix?: Fix; who?: string } = {}): Promise<Cutout> {
      const cut = await inTurn(o.who ?? "", async () => {
        const t = performance.now(), signal = AbortSignal.timeout(max.ms), r = await within(cleaner.cut(photo.data, signal), signal).catch((e: unknown) => {
          // Whatever a cleaning service does wrong, the caller hears one plain refusal and keeps the photo.
          if (e instanceof Refused) throw e;
          log(`cut-out failed: ${kind(e)}`);
          throw new Refused("ניקוי הרקע נכשל", 503);
        });
        log(`cut-out: ${photo.width}x${photo.height} in ${Math.round(performance.now() - t)} ms`);
        return r;
      });
      return { ...(await finishCutout(cut, o.fix)), cleaner: cleaner.name };
    },
    /** Opens a photo and checks it, one at a time: a large one takes a few hundred megabytes while it is open. */
    read(data: Buffer): Promise<Picture> { const r = opening.then(() => readPhoto(data)); opening = r.catch(() => undefined); return r; },
  };
}
export type Cutouts = ReturnType<typeof cutouts>;
