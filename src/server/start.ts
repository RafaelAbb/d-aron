// Puts the server together from its settings. index.ts runs it; tests start it on a temporary folder.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { loadAssets } from "./assets.ts";
import { loadCardArt } from "./closet/card.ts";
import { Closet } from "./closet/closet.ts";
import { cutouts, isnet, type Cleaner, type CutoutLimits } from "./closet/cutouts.ts";
import { photoFolder } from "./closet/photos.ts";
import { ClosetStore } from "./closet/store.ts";
import { weatherSource, type WeatherSource } from "./closet/weather.ts";
import { paths, todayIn, type Config } from "./config.ts";
import { authSecret, openAccounts, Refused } from "./kit/accounts.ts";
import { openAccess } from "./kit/access.ts";
import { kind, log } from "./kit/log.ts";
import { noOAuth, setupOAuth } from "./kit/oauth.ts";
import { LEVEL_SCOPES, SCOPES } from "./permissions.ts";

/** The accounts and who may do what; also what the command line works on. */
export async function openPeople(config: Pick<Config, "dataDir" | "publicUrl" | "authSecret">) {
  const f = paths(config.dataDir);
  const accounts = await openAccounts({ path: f.accounts, secret: authSecret(f.secret, config.authSecret), appName: "daron", publicUrl: config.publicUrl });
  return { accounts, access: openAccess(accounts, { keyPrefix: "dar", scopes: LEVEL_SCOPES, dataDir: config.dataDir }) };
}
export const closetFile = (dir: string) => join(dir, "closet.db");

/** `programs`: the folder with the site's files (public/), the cleaning program and, unless the settings say otherwise, the model. */
export async function startServer(config: Config, o: { programs: string; version: string; cleaner?: Cleaner; cleanerLimits?: Partial<CutoutLimits>; weather?: WeatherSource; today?: () => string }) {
  const { accounts, access } = await openPeople(config);
  const cleaner = o.cleaner ?? isnet({ worker: join(o.programs, "cut-worker.js"), model: config.model ?? join(o.programs, "..", "model", "isnet-general-use.onnx"), memoryMb: config.cleanerMb });
  const cuts = cutouts(cleaner, o.cleanerLimits), weather = o.weather ?? weatherSource({ on: config.weather }), today = o.today ?? (() => todayIn(config.timeZone));
  const open = new Map<string, Closet>();
  const closets = {
    of(space: string): Closet {
      let c = open.get(space);
      if (!c) {
        const dir = access.spaceDir(space);
        try { c = new Closet({ store: new ClosetStore(closetFile(dir), config.city), folder: photoFolder(join(dir, "photos")), cutouts: cuts, today }); }
        catch (e) { console.error(`storage: a closet did not open: ${kind(e)}`); throw new Refused("הארון הזה לא נפתח, ושום דבר בו לא השתנה. ביומן של השרת כתוב למה", 503); }
        open.set(space, c);
      }
      return c;
    },
    close(space: string) { open.get(space)?.store.close(); open.delete(space); },
  };
  const oauth = config.publicUrl ? setupOAuth(accounts, access, config.publicUrl, { resourceName: "D-Aron", scopes: SCOPES }) : noOAuth;
  const app = createApp({ config, accounts, access, oauth, assets: loadAssets(join(o.programs, "public")), art: loadCardArt(join(o.programs, "card")), closets, cutouts: cuts, weather, today, version: o.version });

  // The first person comes in through a one-time link that only this machine's owner can read.
  const setupFile = paths(config.dataDir).setup;
  let setupPath: string | null = null;
  if (accounts.count() === 0) {
    const before = existsSync(setupFile) ? /\/setup\/(set_[\w-]+)/.exec(readFileSync(setupFile, "utf8"))?.[1] : undefined;
    const token = before && access.setupFits(before) ? before : access.setupToken()!;
    setupPath = `/setup/${token}`;
    writeFileSync(setupFile, `${config.publicUrl?.origin ?? ""}${setupPath}\n`, { mode: 0o600 });
    log(`first start: open the link in ${setupFile} to make the first account, the server's admin. It works once.`);
    if (config.showSetup) log(`the link: ${config.publicUrl?.origin ?? ""}${setupPath}`); // asked for by whoever runs a host with no way to open a file
  } else if (existsSync(setupFile)) rmSync(setupFile);
  return { app, accounts, access, closets, setupPath, close: () => { for (const c of open.values()) try { c.store.close(); } catch { /* closed with its closet */ } accounts.db.close(); } };
}
