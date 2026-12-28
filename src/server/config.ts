// Settings, all from environment variables and all optional but DATA_DIR. docs/self-hosting.md lists them.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface Config {
  port: number;
  /** The network address to listen on. By default only this machine; a container or a home network needs 0.0.0.0. */
  host: string;
  /** How many proxies stand in front (0: none, so no forwarded address is believed). */
  proxies: number;
  dataDir: string;
  /** This server's https address: turns on sign-in for AI apps, and secure cookies. */
  publicUrl: URL | null;
  authSecret?: string;
  /** Write the first-setup link to the log too: for a host where the data folder cannot be opened. */
  showSetup: boolean;
  weather: boolean;
  /** Whose forecast a new closet shows, until its owner picks a city. */
  city: string;
  /** Whose midnight ends a day in the history. */
  timeZone: string;
  /** The file of the model that removes the background; null: beside the program. */
  model: string | null;
  /** The most memory that cleaning one photo may take, in megabytes. */
  cleanerMb: number;
}

const zone = (z: string | undefined): string => { const t = z?.trim() || "Asia/Jerusalem"; try { new Intl.DateTimeFormat("en", { timeZone: t }); return t; } catch { console.error("DARON_TIME_ZONE ignored: no such time zone"); return "Asia/Jerusalem"; } };
const whole = (v: string | undefined, or: number, least: number, most: number) => { const n = Math.floor(Number(v ?? or)); return Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : or; };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  let publicUrl: URL | null = null;
  const raw = env.DARON_PUBLIC_URL?.trim();
  if (raw) {
    // A wrong address here would quietly turn off secure cookies, so the server does not start with one.
    const u = URL.canParse(raw) ? new URL(raw) : null;
    if (!u || (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname))) throw new Error("DARON_PUBLIC_URL needs a whole https address");
    publicUrl = new URL(u.origin);
  }
  return {
    port: whole(env.PORT, 8080, 0, 65535), host: env.HOST?.trim() || "127.0.0.1", proxies: whole(env.DARON_PROXIES, 0, 0, 5), dataDir: env.DATA_DIR ?? "./data", publicUrl, authSecret: env.DARON_AUTH_SECRET,
    showSetup: env.DARON_SHOW_SETUP_LINK === "1", weather: env.DARON_WEATHER !== "0", city: env.DARON_CITY?.trim().slice(0, 80) || "תל אביב", timeZone: zone(env.DARON_TIME_ZONE), model: env.DARON_MODEL?.trim() || null, cleanerMb: whole(env.DARON_CLEANER_MB, 1800, 600, 8000),
  };
}
export const paths = (dataDir: string) => ({ accounts: join(dataDir, "accounts.db"), secret: join(dataDir, "auth-secret"), setup: join(dataDir, "first-setup.txt") });
export function serverVersion(root: string): string {
  try { return String((JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: string }).version ?? "0.0.0"); } catch { return "0.0.0"; }
}
/** Today's date there, as YYYY-MM-DD. */
export const todayIn = (timeZone: string, now = new Date()): string => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
