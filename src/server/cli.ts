// The server's command line, for whoever runs the machine:
//   setup-link             the link for making the first account (only while there is none)
//   reset-link <email>     a one-time link for choosing a new password, valid a day
//   people                 who has an account
//   closets                the closets, their ids and how many people see them
//   check                  copies and checks the data now, as every day
//   restore <backup>       puts a copy back. The server must be stopped; what was there moves aside
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, paths } from "./config.ts";
import { backupNow } from "./kit/daily-backup.ts";
import { restore } from "./restore.ts";
import { openPeople } from "./start.ts";

process.umask(0o077);
const [cmd, a] = process.argv.slice(2);
const usage = "commands: setup-link | reset-link <email> | people | closets | check | restore <backup>";
const config = loadConfig(), site = config.publicUrl?.origin ?? `http://localhost:${config.port}`;
const out = (s: string) => process.stdout.write(`${s}\n`);
const fail = (s: string) => { console.error(s); process.exitCode = 1; };

if (cmd === "check" && existsSync(paths(config.dataDir).accounts)) { const r = backupNow(config.dataDir); out(`${r.files} database files and ${r.pictures} pictures copied to ${r.folder} and checked`); }
else if (cmd === "restore") {
  const all = join(config.dataDir, "backups"), list = existsSync(all) ? readdirSync(all).filter((n) => /^(daily|start)-[\w-]+$/.test(n)).sort() : [];
  if (!a || !list.includes(a)) fail(`which backup? ${list.join(", ") || "there is none"}`);
  else try { const r = restore(config.dataDir, a); out(`put back: ${r.files} files. What was there before is in ${r.before}`); out("everyone signs in again and connects their agents again"); if (!r.compared) out("the data that was replaced could not be read, so nobody knows what changed since this copy. Look over who may see each closet, and change passwords that were changed since"); if (r.back.length) out(`these people were taken out after this copy and are in again. Take them out in the settings if that is not what you want: ${r.back.join(", ")}`); } catch (e) { fail((e as Error).message); }
}
else if (!existsSync(paths(config.dataDir).accounts) || !statSync(paths(config.dataDir).accounts).size) fail(`no server data in ${config.dataDir}. ${usage}`);
else {
  const { accounts, access } = await openPeople(config);
  if (cmd === "setup-link") { const t = access.setupToken(); if (t) { out(`${site}/setup/${t}`); writeFileSync(paths(config.dataDir).setup, `${config.publicUrl?.origin ?? ""}/setup/${t}\n`, { mode: 0o600 }); } else fail("this server already has an account; use reset-link for a forgotten password"); }
  else if (cmd === "reset-link" && a) {
    const p = accounts.byEmail(a);
    if (!p) fail("no account with this email");
    else { const r = accounts.makeReset(p.id, "command line"); out(`${site}/reset/${r.token}`); out(`for ${p.name}, once, until ${r.expiresAt}`); }
  }
  else if (cmd === "people") for (const p of accounts.list()) out(`${p.name} <${p.email}>${access.isServerAdmin(p.id) ? "  server admin" : ""}`);
  else if (cmd === "closets") for (const s of access.liveSpaces()) out(`${s.id}  ${access.members(s.id).length} people`);
  else fail(usage);
  accounts.db.close();
}
