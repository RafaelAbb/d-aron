import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { backupNow } from "../src/server/kit/daily-backup.ts";
import { backupAtStart } from "../src/server/kit/start-backup.ts";
import { restore } from "../src/server/restore.ts";
import { closet, PASSWORD, server } from "./helpers.ts";

it("a daily copy holds the data and the pictures of one moment, and puts both back", async () => {
  const s = await closet(), kept = await s.add({ name: "נשאר" }), lost = await s.add({ name: "נמחק" });
  await s.owner.ok("PATCH", "/preferences", { instructions: ["הוראה"] });
  const picture = Buffer.from(await (await s.owner.fetch("GET", lost.photo.url)).arrayBuffer()), r = backupNow(s.dataDir, "2027-03-10");
  expect(r).toMatchObject({ files: 2, pictures: 4 });
  // After the copy: one garment is deleted, another is added.
  await s.owner.ok("DELETE", `/garments/${lost.id}`);
  await s.add({ name: "חדש" });
  expect((await s.owner.fetch("GET", lost.photo.url)).status).toBe(404);
  await s.stop();

  const back = restore(s.dataDir, "daily-2027-03-10");
  expect(existsSync(join(back.before, "accounts.db"))).toBe(true);
  const t = await server({ dataDir: s.dataDir }), b = t.browser();
  await b.ok("POST", "/sign-in", { email: "owner@example.com", password: PASSWORD });
  const c = await b.ok("GET", "/closet");
  expect(c.garments.map((g: { name: string }) => g.name)).toEqual(["נמחק", "נשאר"]);
  expect(c.preferences.instructions).toEqual(["הוראה"]);
  expect(Buffer.from(await (await b.fetch("GET", lost.photo.url)).arrayBuffer()).equals(picture)).toBe(true);
  expect((await b.fetch("GET", kept.photo.url)).status).toBe(200);
  // The copy itself is still whole after the restored server changed things.
  await b.ok("DELETE", `/garments/${lost.id}`);
  expect(readdirSync(join(s.dataDir, "backups", "daily-2027-03-10", "spaces", s.space, "photos"))).toHaveLength(4);
  await t.stop();
});

it("keeps two weeks of copies, and pictures take room once", async () => {
  const s = await closet(), g = await s.add();
  for (let d = 1; d <= 20; d++) backupNow(s.dataDir, `2027-01-${String(d).padStart(2, "0")}`);
  const days = readdirSync(join(s.dataDir, "backups"));
  expect(days).toHaveLength(14);
  expect(days.sort()[0]).toBe("daily-2027-01-07");
  expect(statSync(join(s.dataDir, "spaces", s.space, "photos", g.photo.url.split("/").pop())).nlink).toBe(15);
});

it("refuses to put back something that is not a whole copy, and touches nothing", async () => {
  const s = await closet(), before = readdirSync(s.dataDir).sort();
  expect(() => restore(s.dataDir, "daily-nothing")).toThrow();
  expect(readdirSync(s.dataDir).sort()).toEqual(before);
});

it("does not open a closet that a newer version wrote, and leaves its file as it was", async () => {
  const s = await closet();
  await s.add();
  await s.stop();
  const { DatabaseSync } = await import("node:sqlite"), file = join(s.dataDir, "spaces", s.space, "closet.db"), db = new DatabaseSync(file);
  db.exec("PRAGMA user_version = 99; PRAGMA wal_checkpoint(TRUNCATE)"); db.close();
  const bytes = readFileSync(file), t = await server({ dataDir: s.dataDir }), b = t.browser();
  await b.ok("POST", "/sign-in", { email: "owner@example.com", password: PASSWORD });
  expect((await b.call("GET", "/closet")).status).toBe(503);
  expect(readFileSync(file).equals(bytes)).toBe(true);

});

it("a restore does not bring back someone who was taken out, nor any key or session", async () => {
  const s = await closet(), g = await s.guest(), k = await s.key({ edit: true }), open = (await s.owner.ok("POST", "/closet/invitations", { name: "x" })).link;
  backupNow(s.dataDir, "2027-03-10");
  expect(() => restore(s.dataDir, "daily-2027-03-10")).toThrow(/running/);
  expect((await s.owner.call("GET", "/me")).status).toBe(200); // and nothing moved
  await s.stop();
  restore(s.dataDir, "daily-2027-03-10");
  const t = await server({ dataDir: s.dataDir }), port = (b: typeof g) => { b.base = t.base; return b; };
  expect((await port(g).call("GET", "/closet")).status).toBe(401);
  expect((await port(s.owner).call("GET", "/closet")).status).toBe(401);
  expect((await fetch(`${t.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${k.key}` }, body: "{}" })).status).toBe(401);
  expect((await t.browser().call("GET", new URL(open).pathname)).status).toBe(404);
});
it("a copy that fails leaves the good one of the same day, and half a copy is never put back", async () => {
  const s = await closet();
  await s.add();
  const good = backupNow(s.dataDir, "2027-03-10").folder;
  await s.stop();
  writeFileSync(join(s.dataDir, "spaces", s.space, "closet.db"), "damaged");
  expect(() => backupNow(s.dataDir, "2027-03-10")).toThrow();
  expect(statSync(join(good, "spaces", s.space, "closet.db")).size).toBeGreaterThan(1000);
  expect(() => restore(s.dataDir, "daily-2027-03-10.part")).toThrow(/whole/);
  restore(s.dataDir, "daily-2027-03-10");
  expect(readdirSync(join(s.dataDir, "spaces", s.space, "photos"))).toHaveLength(2);
});
it("a server that starts again and again with nothing new makes one copy, so the one from before stays", async () => {
  const s = await closet();
  await s.stop();
  const first = backupAtStart(s.dataDir, () => undefined);
  expect(first).toBeTruthy();
  for (let i = 0; i < 12; i++) expect(backupAtStart(s.dataDir, () => undefined)).toBeNull();
  expect(readdirSync(join(s.dataDir, "backups")).filter((n) => n.startsWith("start-"))).toEqual([first]);
});

it("a restore says who is in again, keeps a newer password, and takes the copy of a start too, with the pictures that are there", async () => {
  const s = await closet(), g = await s.guest("looker"), { person } = await g.ok("GET", "/me"), a = await s.add();
  await s.stop();
  const start = backupAtStart(s.dataDir, () => undefined)!, t = await server({ dataDir: s.dataDir }), owner = t.browser();
  await owner.ok("POST", "/sign-in", { email: "owner@example.com", password: PASSWORD });
  await owner.ok("DELETE", `/closet/people/${person.id}`);
  await owner.ok("PUT", "/me/password", { current: PASSWORD, next: "a newer long password" });
  await t.stop();
  expect(restore(s.dataDir, start).back).toEqual(["looker"]);
  const u = await server({ dataDir: s.dataDir }), again = u.browser();
  expect((await again.call("POST", "/sign-in", { email: "owner@example.com", password: PASSWORD })).status).toBe(401);
  await again.ok("POST", "/sign-in", { email: "owner@example.com", password: "a newer long password" });
  expect((await again.fetch("GET", (await again.ok("GET", `/garments/${a.id}`)).photo.url)).status).toBe(200);
});

it("damaged accounts are no reason to refuse a restore, and it says that nothing could be compared", async () => {
  const s = await closet(); await s.add(); backupNow(s.dataDir, "2027-03-10"); await s.stop();
  writeFileSync(join(s.dataDir, "accounts.db"), "damaged ".repeat(2000));
  expect(restore(s.dataDir, "daily-2027-03-10")).toMatchObject({ compared: false, back: [] });
  const t = await server({ dataDir: s.dataDir }); await t.browser().ok("POST", "/sign-in", { email: "owner@example.com", password: PASSWORD });
});
