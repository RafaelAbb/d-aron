// Every address of the API, with its rules. What is said here is also what /api/v1/openapi.json says.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Request, Response } from "express";
import { z } from "zod";
import type { AppParts } from "./app.ts";
import { ownerOf } from "./app.ts";
import type { GarmentView } from "./closet/closet.ts";
import type { Outfit } from "../core/words.ts";
import { PHOTO_LIMITS, PHOTO_TYPES } from "./closet/photos.ts";
import * as C from "./contract.ts";
import { checkDetails, checkPassword, Refused } from "./kit/accounts.ts";
import { addressOf, agentOf, Guesses, sessionOf, whoOf } from "./kit/http.ts";
import { agentScopes } from "./permissions.ts";
import { route, type Route } from "./route.ts";
import type { UploadLinks } from "./uploads.ts";

const PHOTO = { limit: PHOTO_LIMITS.bytes, types: PHOTO_TYPES };
const START_NAME = "הארון שלי";
/** The page does not wait for a slow forecast: it asks for it again by itself. */
const soon = <T>(w: Promise<T>): Promise<T | null> => Promise.race([w, new Promise<null>((ok) => setTimeout(ok, 1500, null).unref())]);
const id = (req: Request) => req.params.id!;
const Named = z.strictObject({ name: z.string().min(1).max(60) });
const Link = z.object({ link: z.string(), expiresAt: z.string() });
const Password = z.string().max(200), Mail = z.string().max(200);
const NewPerson = z.strictObject({ name: z.string().max(200), email: Mail, password: Password });
const PersonShape = z.object({ id: z.string(), name: z.string(), email: z.string() });
const Permissions = z.strictObject({ edit: z.boolean(), photos: z.boolean() });
const Agent = z.object({ id: z.string(), name: z.string(), person: z.string(), mine: z.boolean(), edit: z.boolean(), photos: z.boolean(), signedInByItself: z.boolean(), createdAt: z.string(), lastUsedAt: z.string().nullable(), expiresAt: z.string().nullable() });
const Invitation = z.object({ id: z.string(), name: z.string(), expiresAt: z.string() });
const Cleaned = z.object({ garment: C.Garment, box: C.Box.nullable().describe("where the garment was in the photo"), problem: z.string().nullable().describe("why the background was not removed; the photo itself is kept"), alike: z.array(C.Alike).describe("garments that may be the same one: ask, and merge nothing by yourself") });

export function apiRoutes(p: AppParts & { origin(req: Request): string; uploads: UploadLinks; mayClean(person: string): string; card(res: Response, space: string, person: string, key?: string): Promise<{ jpeg: Buffer }> }): Route[] {
  const { accounts, access, oauth, closets, origin, mayClean } = p;
  const at = (req: Request) => closets.of(whoOf(req).space), guest = (req: Request) => whoOf(req).level === "view", me = (req: Request) => whoOf(req).person.id;
  const picture = (space: string, s: { file: string; width: number; height: number } | null) => s && { url: `/api/v1/photos/${space}/${s.file}`, width: s.width, height: s.height };
  /** A garment as the caller may see it. Whoever was only invited to look does not see the private note, nor when it was worn. */
  const shown = (req: Request, g: GarmentView) => {
    const sp = whoOf(req).space, { photo, original, clean, ...rest } = g;
    return { ...rest, ...(guest(req) ? { note: "", lastWorn: null, daysSinceWorn: null } : {}), photo: photo && { ...picture(sp, photo)!, kind: photo.kind }, original: guest(req) ? null : picture(sp, original), clean: guest(req) ? null : picture(sp, clean) };
  };

  // ----- slowing down -----
  // Wrong tries are counted three ways: by address, by account from one address, and, with a much higher ceiling, by
  // account from everywhere. That last count does not hold back an address that the person signed in from before, so
  // whoever tries their mail from many places does not keep them out at home.
  const wrong = new Guesses(10), everywhere = new Guesses(100, 60 * 60_000), known = new Set<string>();
  const ip = (req: Request) => `ip ${addressOf(req)}`, mail = (email: string) => email.trim().toLowerCase();
  const slow = (...names: string[]) => { if (wrong.blocked(...names)) throw new Refused("יותר מדי ניסיונות. נסו שוב בעוד כמה דקות", 429); };
  const cookies = (res: Response, list: string[]) => { for (const c of list) res.append("set-cookie", c); };
  /** Signs in someone who has just proved who they are, by an invitation or a one-time link. */
  const enter = async (res: Response, email: string, password: string) => { cookies(res, await accounts.signIn(email, password) ?? []); return { ok: true }; };
  const signIn = async (req: Request, res: Response, email: string, password: string) => {
    const from = ip(req), here = `${from} ${mail(email)}`, all = mail(email);
    slow(from, here);
    if (everywhere.blocked(all) && !known.has(here)) throw new Refused("יותר מדי ניסיונות. נסו שוב בעוד כמה דקות", 429);
    // Counted before the slow check, so many guesses at once are not more guesses.
    wrong.fail(from, here); everywhere.fail(all);
    const list = await accounts.signIn(email, password);
    if (!list) throw new Refused("המייל או הסיסמה לא נכונים", 401);
    wrong.clear(here); wrong.forgive(from); everywhere.forgive(all);
    known.delete(here); known.add(here); // the newest last
    if (known.size > 5000) known.delete(known.values().next().value!);
    cookies(res, list);
    return { ok: true };
  };
  /** A one-time link: guessing one is slowed down like guessing a password. */
  const oneTime = <T>(req: Request, find: (token: string) => T | null): T => {
    slow(ip(req));
    const r = find(req.params.token!);
    if (!r) { wrong.fail(ip(req)); throw new Refused("הקישור כבר לא בתוקף: נוצל, פג או בוטל", 404); }
    return r;
  };

  const signing: Route[] = [
    route({ method: "post", path: "/sign-in", name: "signIn", about: "Signs a person in, with a session cookie", group: "Signing in", who: "anyone", body: z.strictObject({ email: Mail, password: Password }), reply: C.Ok, refuses: [401], run: ({ req, res, body }) => signIn(req, res, body.email, body.password) }),
    route({ method: "post", path: "/sign-out", name: "signOut", about: "Ends this session", group: "Signing in", who: "anyone", reply: C.Ok, run: async ({ req, res }) => { cookies(res, await accounts.signOut(req.header("cookie") ?? "")); res.set("clear-site-data", '"cache"'); return { ok: true }; } }),
    route({ method: "get", path: "/setup/:token", name: "getSetup", about: "Whether the first-setup link still works", group: "Signing in", who: "anyone", reply: C.Ok, refuses: [404], run: ({ req }) => { oneTime(req, (t) => access.setupFits(t) || null); return { ok: true }; } }),
    route({ method: "post", path: "/setup/:token", name: "setUp", about: "Makes the first account, the server's admin, with a closet of its own", group: "Signing in", who: "anyone", body: NewPerson, reply: C.Ok, refuses: [404], run: async ({ req, res, body }) => {
      oneTime(req, (t) => access.setupFits(t) || null);
      const d = checkDetails(body);
      await access.setUp(req.params.token!, d, START_NAME);
      return enter(res, d.email, d.password);
    } }),
    route({ method: "get", path: "/invite/:token", name: "getInvitation", about: "What an invitation offers", group: "Signing in", who: "anyone", refuses: [404], reply: z.object({ kind: z.enum(["look", "own"]).describe("to look at someone's closet, or to have one"), from: z.string(), name: z.string(), expiresAt: z.string(), me: z.string().nullable().describe("who is signed in here now") }), run: async ({ req }) => {
      const i = oneTime(req, access.inviteFor), s = await accounts.sessionOf(req.header("cookie"));
      return { kind: i.kind === "space" ? "own" as const : "look" as const, from: i.from, name: i.name, expiresAt: i.expiresAt, me: s?.session.person.name ?? null };
    } }),
    route({ method: "post", path: "/invite/:token", name: "acceptInvitation", about: "Joins with a new account, or with the one that is signed in", group: "Signing in", who: "anyone", body: z.union([z.strictObject({ join: z.literal(true) }), NewPerson]), reply: z.object({ ok: z.boolean(), closet: z.string() }), refuses: [401, 404, 409], run: async ({ req, res, body }) => {
      const token = req.params.token!;
      oneTime(req, access.inviteFor);
      if ("join" in body) {
        const s = await accounts.sessionOf(req.header("cookie"));
        if (!s) throw new Refused("צריך להיכנס לחשבון", 401);
        return { ok: true, closet: access.accept(token, s.session.person).id };
      }
      const d = checkDetails(body), person = await accounts.create(d).catch((e: unknown) => { if (e instanceof Refused && e.status === 409) wrong.fail(ip(req)); throw e; }); // or an invitation could be used to ask who has an account
      let closet;
      try { closet = access.accept(token, person); } catch (e) { accounts.remove(person.id); throw e; }
      await enter(res, d.email, d.password);
      return { ok: true, closet: closet.id };
    } }),
    route({ method: "get", path: "/reset/:token", name: "getReset", about: "Whose password a one-time link replaces", group: "Signing in", who: "anyone", reply: z.object({ name: z.string() }), refuses: [404], run: ({ req }) => ({ name: oneTime(req, accounts.resetFor).name }) }),
    route({ method: "post", path: "/reset/:token", name: "resetPassword", about: "Chooses a new password. Ends every session and every agent of that person", group: "Signing in", who: "anyone", body: z.strictObject({ password: Password }), reply: C.Ok, refuses: [404], run: async ({ req, res, body }) => {
      oneTime(req, accounts.resetFor);
      checkPassword(body.password);
      const who = await accounts.useReset(req.params.token!, body.password);
      if (!who) throw new Refused("הקישור כבר לא בתוקף", 404);
      access.endKeysOf(who.id); // whoever had the old password may have made one
      return enter(res, who.email, body.password);
    } }),
    route({ method: "get", path: "/me", name: "getMe", about: "Who is signed in, and the closets they can open", group: "Account", who: "person", reply: z.object({ person: PersonShape, serverAdmin: z.boolean(), sessions: z.number().int(), closets: z.array(z.object({ id: z.string(), name: z.string(), owner: z.string(), level: C.Level })), version: z.string().describe("of the server: a page that was opened before it changed loads itself again") }), run: ({ req }) => {
      const { person } = sessionOf(req);
      return { person, serverAdmin: access.isServerAdmin(person.id), sessions: accounts.sessionCount(person.id), closets: access.spacesOf(person.id).map((s) => ({ id: s.id, name: s.name, owner: accounts.byId(ownerOf(access, s.id))?.name ?? "", level: s.level })), version: p.version };
    } }),
    route({ method: "patch", path: "/me", name: "renameMe", about: "Changes the name that others see", group: "Account", who: "person", body: Named, reply: C.Ok, run: ({ req, body }) => { accounts.rename(sessionOf(req).person.id, body.name); return { ok: true }; } }),
    route({ method: "put", path: "/me/password", name: "changePassword", about: "Changes the password, signs the other devices out and, unless told otherwise, disconnects this person's agents", group: "Account", who: "person", body: z.strictObject({ current: Password, next: Password, agents: z.enum(["disconnect", "keep"]).default("disconnect") }), reply: C.Ok, refuses: [403, 429], run: async ({ req, body }) => {
      const s = sessionOf(req), name = `password of ${s.person.id}`;
      slow(name);
      wrong.fail(name);
      checkPassword(body.next);
      if (!(await accounts.changePassword(s.person.id, body.current, body.next, s.id))) throw new Refused("הסיסמה הנוכחית לא נכונה", 403);
      wrong.clear(name);
      if (body.agents === "disconnect") access.endKeysOf(s.person.id); // whoever knew the old password may have made one
      return { ok: true };
    } }),
    route({ method: "delete", path: "/me/other-sessions", name: "signOutOthers", about: "Signs this person out everywhere else", group: "Account", who: "person", reply: z.object({ ended: z.number().int() }), run: ({ req }) => ({ ended: accounts.endOtherSessions(sessionOf(req).person.id, sessionOf(req).id) }) }),
    route({ method: "get", path: "/connect/:id", name: "getConnection", about: "An AI app that waits for this person's approval", group: "Account", who: "person", refuses: [404], reply: z.object({ app: z.string(), returnsTo: z.string(), closets: z.array(z.object({ id: z.string(), owner: z.string(), level: C.Level })) }), run: ({ req }) => {
      const c = oauth.pending(id(req));
      if (!c) throw new Refused("הבקשה פגה. חזרו לאפליקציה והתחילו את החיבור מחדש", 404);
      return { ...c, closets: access.spacesOf(sessionOf(req).person.id).map((s) => ({ id: s.id, owner: accounts.byId(ownerOf(access, s.id))?.name ?? "", level: s.level })) };
    } }),
    route({ method: "post", path: "/connect/:id", name: "answerConnection", about: "Approves or declines it, and says where to go back to", group: "Account", who: "person", body: z.strictObject({ allow: z.boolean(), closet: C.Id.optional(), edit: z.boolean().default(false), photos: z.boolean().default(false) }), reply: z.object({ go: z.string() }), refuses: [403, 404], run: ({ req, body }) => {
      const { person } = sessionOf(req), closet = body.closet ?? access.spacesOf(person.id)[0]?.id ?? "";
      return { go: oauth.decide(id(req), person, { allow: body.allow, space: closet, scopes: agentScopes(access.levelOf(closet, person.id) ?? "view", body) }) };
    } }),
  ];

  const clothes: Route[] = [
    route({ method: "get", path: "/closet", name: "getCloset", about: "Everything the site shows, in one answer", group: "Closet", who: "closet", reply: z.object({ id: z.string(), owner: z.string(), level: C.Level, today: C.DateKey, garments: z.array(C.Garment), choice: C.Outfit, history: z.array(C.Worn), preferences: C.Preferences.nullable(), weather: C.Weather.nullable() }), run: async ({ req }) => {
      const w = whoOf(req), c = at(req), g = guest(req), person = g ? ownerOf(access, w.space) : me(req), preferences = g ? null : c.store.preferences();
      return { id: w.space, owner: accounts.byId(ownerOf(access, w.space))?.name ?? "", level: w.level, today: p.today(), garments: c.garments().filter((x) => !g || (x.state !== "waiting" && x.state !== "out")).map((x) => shown(req, x)), choice: c.store.choice(person),
        history: g ? [] : c.store.history(person).map(({ date, outfit }) => ({ date, outfit })), preferences, weather: preferences && await soon(p.weather.today(preferences.city)) };
    } }),
    route({ method: "get", path: "/garments/:id", name: "getGarment", about: "One garment", group: "Clothes", who: "closet", reply: C.Garment, refuses: [404], run: ({ req }) => { const g = at(req).garment(id(req)); if (guest(req) && (g.state === "waiting" || g.state === "out")) throw new Refused("אין בגד כזה בארון", 404); return shown(req, g); } }),
    route({ method: "post", path: "/garments", name: "addGarment", about: "Adds a garment by its details. It waits for a photo, and then for a yes (state: in)", group: "Clothes", who: "edit", body: C.Details, reply: C.Garment, refuses: [409], run: ({ req, body }) => shown(req, at(req).add(body)) }),
    route({ method: "patch", path: "/garments/:id", name: "changeGarment", about: "Changes the fields that were sent", group: "Clothes", who: "edit", body: C.DetailsPatch, reply: C.Garment, refuses: [404, 409], run: ({ req, body }) => shown(req, at(req).change(id(req), body)) }),
    route({ method: "delete", path: "/garments/:id", name: "deleteGarment", about: "Deletes a garment and its photos for good. Only people can, on the site", group: "Clothes", who: "edit", reply: C.Ok, refuses: [404], run: ({ req }) => { at(req).remove(id(req)); return { ok: true }; } }),
    route({ method: "put", path: "/garments/:id/photo", name: "setPhoto", about: "Keeps the photo of a garment that waits, without its hidden details, and removes the background. To replace the photo of one that is in the closet: add another with the same details, send its photo, and merge", group: "Clothes", who: "edit", photo: PHOTO, reply: Cleaned, refuses: [404, 409, 429, 503, 504], before: (req) => { at(req).takesPhoto(id(req)); return mayClean(me(req)); }, run: async ({ req, body }) => { const r = await at(req).setPhoto(id(req), body as unknown as Buffer, me(req)); return { ...r, garment: shown(req, r.garment) }; } }),
    route({ method: "post", path: "/garments/:id/photo/fix", name: "fixPhoto", about: "Removes the background again from the kept photo, straightened or from a part of it", group: "Clothes", who: "edit", body: C.Fix, reply: z.object({ garment: C.Garment, box: C.Box }), refuses: [404, 409, 429, 503, 504], run: async ({ req, body }) => { mayClean(me(req)); const r = await at(req).cleanAgain(id(req), body, me(req)); return { ...r, garment: shown(req, r.garment) }; } }),
    route({ method: "patch", path: "/garments/:id/photo", name: "choosePhoto", about: "Shows the original photo, or the one without the background", group: "Clothes", who: "edit", body: z.strictObject({ show: z.enum(["original", "clean"]) }), reply: C.Garment, refuses: [404, 409], run: ({ req, body }) => shown(req, at(req).show(id(req), body.show)) }),
    route({ method: "post", path: "/garments/:id/merge", name: "mergeGarment", about: "It is the same garment: a waiting garment's photos replace another's, and the waiting one goes", group: "Clothes", who: "edit", body: z.strictObject({ into: C.Id }), reply: C.Garment, refuses: [404, 409], run: ({ req, body }) => shown(req, at(req).merge(id(req), body.into)) }),
    route({ method: "get", path: "/garments/:id/alike", name: "getAlike", about: "Garments that may be this one, by their photos. Only ever a question for a person", group: "Clothes", who: "edit", reply: z.array(C.Alike), refuses: [404], run: ({ req }) => at(req).alike(id(req)) }),
    route({ method: "get", path: "/photos/:closet/:file", name: "getPhoto", about: "A photo, for the people of its closet", group: "Clothes", who: "person", reply: { media: "image/webp", about: "The photo" }, refuses: [403, 404], run: ({ req, res }) => {
      const sp = req.params.closet!, level = access.space(sp) ? access.levelOf(sp, sessionOf(req).person.id) : null;
      if (!level) throw new Refused("אין לך גישה לתמונה הזו", 403);
      const c = closets.of(sp), file = req.params.file!, row = c.store.photo(file);
      // Someone who was invited to look gets what the closet shows, and not the photo behind it.
      if (!row || (level === "view" && (!row.shown || ["waiting", "out"].includes(c.store.garment(row.garment)?.state ?? "out")))) throw new Refused("אין תמונה כזו", 404);
      res.set({ "content-type": "image/webp", "cache-control": "private, max-age=604800, immutable", "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin" }).send(c.photo(file));
    } }),
    route({ method: "post", path: "/cutouts", name: "cutOut", about: "Removes the background from a photo of one garment and gives it back. Nothing is kept", group: "Photos", who: "edit-or-agent", photo: PHOTO, reply: { media: "image/webp", about: "The garment, trimmed, with nothing behind it. Cutout-Box says where it was in the photo (left, top, width, height, as parts of it) and Cutout-Service who did it" }, refuses: [429, 503, 504], before: (req) => mayClean((agentOf(req) ?? whoOf(req)).person.id), run: async ({ req, res, body }) => {
      const r = await p.cutouts.cut(await p.cutouts.read(body as unknown as Buffer), { who: (agentOf(req) ?? whoOf(req)).person.id });
      res.set({ "content-type": "image/webp", "cache-control": "no-store", "cutout-box": r.box.map((v) => v.toFixed(4)).join(","), "cutout-service": r.cleaner }).send(r.data);
    } }),
    route({ method: "get", path: "/uploads/:token", name: "getUpload", about: "Which garment a one-time link takes a photo for", group: "Photos", who: "link", reply: z.object({ name: z.string() }), run: ({ req }) => ({ name: oneTime(req, p.uploads.find).name }) }),
    route({ method: "put", path: "/uploads/:token", name: "uploadPhoto", about: "Sends that photo. The link works once", group: "Photos", who: "link", photo: PHOTO, reply: z.object({ ok: z.boolean(), name: z.string(), problem: z.string().nullable(), waits: z.boolean().describe("it looks like a garment that is already there, so it waits for a person on the site") }), refuses: [409, 503, 504], before: (req) => mayClean(oneTime(req, p.uploads.find).person), run: async ({ req, body }) => {
      const u = oneTime(req, p.uploads.find);
      const r = await p.uploads.use(req.params.token!, () => closets.of(u.space).photoLater(u.garment, body as unknown as Buffer, u.person, () => { if (!p.uploads.find(req.params.token!)) throw new Refused("הקישור כבר לא בתוקף", 404); }));
      return { ok: true, name: u.name, problem: r.problem, waits: r.garment.state === "waiting" };
    } }),
  ];

  const searches = new Guesses(120);
  const wearing: Route[] = [
    route({ method: "get", path: "/choice", name: "getChoice", about: "The set that is chosen now", group: "Wearing", who: "closet", reply: C.Outfit, run: ({ req }) => at(req).store.choice(guest(req) ? ownerOf(access, whoOf(req).space) : me(req)) }),
    route({ method: "put", path: "/choice", name: "setChoice", about: "Writes the whole set. A type that is left out becomes empty", group: "Wearing", who: "edit", body: C.Outfit, reply: C.Outfit, refuses: [404, 409], run: ({ req, body }) => at(req).choose(me(req), body) }),
    route({ method: "patch", path: "/choice", name: "changeChoice", about: "Changes only the types that were sent; null empties one. What someone else changed meanwhile stays", group: "Wearing", who: "edit", body: C.OutfitPatch, reply: C.Outfit, refuses: [404, 409], run: ({ req, body }) => at(req).choose(me(req), { ...at(req).store.choice(me(req)), ...body } as Outfit) }),
    route({ method: "get", path: "/choice/picture", name: "getChoicePicture", about: "The set that is chosen now as one picture, with what each garment is and the day's weather. Drawn when it is asked for, always in the same way, and not kept. An agent needs the pictures permission", group: "Wearing", who: "look-or-agent", reply: { media: "image/jpeg", about: "The picture, 1080 wide" }, refuses: [409, 429, 503], run: async ({ req, res }) => {
      const a = agentOf(req), { jpeg } = await (a ? p.card(res, a.space, a.person.id, a.keyId) : p.card(res, whoOf(req).space, me(req)));
      res.set({ "content-type": "image/jpeg", "cache-control": "no-store", "content-disposition": `inline; filename="d-aron-${p.today()}.jpg"`, "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin" }).send(jpeg);
    } }),
    route({ method: "get", path: "/history", name: "getHistory", about: "What was worn in the last days, the newest first", group: "Wearing", who: "edit", query: z.object({ days: z.coerce.number().int().min(1).max(366).default(30) }), reply: z.array(C.Worn), run: ({ req, query }) => at(req).history(me(req), query.days).map(({ date, outfit }) => ({ date, outfit })) }),
    route({ method: "put", path: "/history/:date", name: "setWorn", about: "Writes what was worn on a day, in place of what was written for it", group: "Wearing", who: "edit", body: C.Outfit, reply: C.Worn, refuses: [404, 409], run: ({ req, body }) => at(req).wore(me(req), body, C.DateKey.safeParse(req.params.date).success ? req.params.date! : "?") }),
    route({ method: "delete", path: "/history/:date", name: "removeWorn", about: "Takes a day off the history", group: "Wearing", who: "edit", reply: C.Ok, run: ({ req }) => ({ ok: at(req).store.removeWorn(me(req), req.params.date!) }) }),
    route({ method: "get", path: "/preferences", name: "getPreferences", about: "City, instructions for agents, and days without a repeat", group: "Preferences", who: "edit", reply: C.Preferences, run: ({ req }) => at(req).store.preferences() }),
    route({ method: "patch", path: "/preferences", name: "changePreferences", about: "Changes the fields that were sent", group: "Preferences", who: "edit", body: C.PreferencesPatch, reply: C.Preferences, run: ({ req, body }) => at(req).setPreferences(body) }),
    route({ method: "get", path: "/weather", name: "getWeather", about: "Today's forecast for the closet's city; null when there is none right now", group: "Preferences", who: "edit", reply: C.Weather.nullable(), run: ({ req }) => p.weather.today(at(req).store.preferences().city) }),
    route({ method: "get", path: "/cities", name: "findCities", about: "Cities by name, for the forecast", group: "Preferences", who: "edit", query: z.object({ name: z.string().min(2).max(60) }), reply: z.array(z.object({ name: z.string(), country: z.string(), region: z.string() })), refuses: [422, 429, 503], run: async ({ req, query }) => {
      if (!p.config.weather) throw new Refused("התחזית כבויה בשרת הזה", 503);
      if (searches.blocked(me(req))) throw new Refused("הרבה חיפושים בזמן קצר. נסו שוב בעוד כמה דקות", 429);
      searches.fail(me(req));
      try { return (await p.weather.cities(query.name)).map(({ name, country, region }) => ({ name, country, region })); } catch { throw new Refused("שירות מזג האוויר לא עונה כרגע", 503); }
    } }),
  ];

  const people: Route[] = [
    route({ method: "get", path: "/closet/people", name: "getPeople", about: "Who sees the closet, open invitations, and agents. An invited person sees only their own agents", group: "People and agents", who: "closet", reply: z.object({ people: z.array(z.object({ id: z.string(), name: z.string(), level: C.Level })), invitations: z.array(Invitation), agents: z.array(Agent), mcp: z.string(), signInForApps: z.boolean(), version: z.string(), backup: z.string().nullable() }), run: ({ req }) => {
      const w = whoOf(req), owner = w.level === "manage";
      return { people: owner ? access.members(w.space).map(({ id: i, name, level }) => ({ id: i, name, level })) : [], invitations: owner ? access.openInvites({ space: w.space }).map(({ id: i, name, expiresAt }) => ({ id: i, name, expiresAt })) : [],
        agents: access.keys(w.space, owner ? undefined : w.person.id).map((k) => ({ id: k.id, name: k.name, person: k.person, mine: k.userId === w.person.id, edit: k.scopes.includes("edit"), photos: k.scopes.includes("photos"), signedInByItself: !!k.app, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, expiresAt: k.expiresAt })),
        mcp: `${origin(req)}/mcp`, signInForApps: !!oauth.metadataUrl, version: p.version, backup: lastBackup(p.config.dataDir) };
    } }),
    route({ method: "post", path: "/closet/invitations", name: "invite", about: "A one-time link, for a week, to look at this closet and change nothing", group: "People and agents", who: "owner", body: Named, reply: Link, refuses: [409], run: ({ req, body }) => { const w = whoOf(req), r = access.invite({ kind: "member", name: body.name, space: w.space, level: "view" }, w.person); return { link: `${origin(req)}/invite/${r.token}`, expiresAt: r.expiresAt }; } }),
    route({ method: "delete", path: "/closet/invitations/:id", name: "cancelInvitation", about: "Ends an invitation that was not used", group: "People and agents", who: "owner", reply: C.Ok, run: ({ req }) => ({ ok: access.cancelInvite(id(req), { space: whoOf(req).space }) }) }),
    route({ method: "delete", path: "/closet/people/:id", name: "removePerson", about: "The owner takes someone out, or a person leaves", group: "People and agents", who: "closet", reply: C.Ok, refuses: [400, 404], run: ({ req }) => {
      const w = whoOf(req);
      if (w.level !== "manage" && id(req) !== w.person.id) throw new Refused("רק הבעלים של הארון יכולים לעשות את זה", 403);
      access.removeMember(w.space, id(req), w.person);
      return { ok: true };
    } }),
    route({ method: "post", path: "/closet/agents", name: "addAgent", about: "A key for an agent, shown once. It starts by looking only, for 90 days", group: "People and agents", who: "closet", body: Named, reply: z.object({ id: z.string(), key: z.string(), mcp: z.string() }), refuses: [409], run: ({ req, body }) => { const w = whoOf(req), k = access.makeKey(w.person, w.space, { name: body.name, scopes: agentScopes(w.level, {}) }); return { id: k.id, key: k.key, mcp: `${origin(req)}/mcp` }; } }),
    route({ method: "patch", path: "/closet/agents/:id", name: "changeAgent", about: "Turns an agent's editing and photos on or off", group: "People and agents", who: "owner", body: Permissions.partial(), reply: Permissions, refuses: [404], run: ({ req, body }) => {
      const w = whoOf(req), k = access.keys(w.space).find((x) => x.id === id(req)), now = { edit: !!k?.scopes.includes("edit"), photos: !!k?.scopes.includes("photos") };
      const scopes = k && access.setKeyScopes(k.id, w.space, agentScopes(access.levelOf(w.space, k.userId) ?? "view", { ...now, ...body }), w.person);
      if (!scopes) throw new Refused("אין אג'נט כזה", 404);
      return { edit: scopes.includes("edit"), photos: scopes.includes("photos") };
    } }),
    route({ method: "delete", path: "/closet/agents/:id", name: "removeAgent", about: "Disconnects an agent at once", group: "People and agents", who: "closet", reply: C.Ok, run: ({ req }) => ({ ok: access.revokeKey(id(req), whoOf(req).space, whoOf(req).person, whoOf(req).level !== "manage") }) }),
  ];

  // The server's admin sees that closets exist, never what is in them.
  const admin: Route[] = [
    route({ method: "get", path: "/admin", name: "getServer", about: "The accounts, and that closets exist", group: "Server", who: "admin", reply: z.object({ closets: z.array(z.object({ id: z.string(), owner: z.string(), people: z.number().int(), bytes: z.number().int() })), invitations: z.array(Invitation), people: z.array(PersonShape.extend({ admin: z.boolean() })) }), run: () => ({
      closets: access.spaceList().map((s) => ({ id: s.id, owner: accounts.byId(ownerOf(access, s.id))?.name ?? "", people: s.people, bytes: s.bytes })),
      invitations: access.openInvites({ kind: "space" }).map(({ id: i, name, expiresAt }) => ({ id: i, name, expiresAt })), people: accounts.list().map((x) => ({ ...x, admin: access.isServerAdmin(x.id) })),
    }) }),
    route({ method: "post", path: "/admin/invitations", name: "inviteOwner", about: "A one-time link for someone to have a closet of their own", group: "Server", who: "admin", body: Named, reply: Link, refuses: [409], run: ({ req, body }) => { const r = access.invite({ kind: "space", name: body.name }, sessionOf(req).person); return { link: `${origin(req)}/invite/${r.token}`, expiresAt: r.expiresAt }; } }),
    route({ method: "delete", path: "/admin/invitations/:id", name: "cancelOwnerInvitation", about: "Ends such an invitation", group: "Server", who: "admin", reply: C.Ok, run: ({ req }) => ({ ok: access.cancelInvite(id(req), { kind: "space" }) }) }),
    route({ method: "post", path: "/admin/people/:id/reset", name: "makeReset", about: "A one-time link, for a day, to choose a new password", group: "Server", who: "admin", reply: Link, refuses: [404], run: ({ req }) => {
      if (!accounts.byId(id(req))) throw new Refused("אין חשבון כזה", 404);
      const r = accounts.makeReset(id(req), sessionOf(req).person.id);
      return { link: `${origin(req)}/reset/${r.token}`, expiresAt: r.expiresAt };
    } }),
    route({ method: "delete", path: "/admin/closets/:id", name: "removeCloset", about: "Takes a closet off the server. Its files move aside, to removed-spaces, and are not deleted", group: "Server", who: "admin", reply: C.Ok, run: ({ req }) => { if (!access.space(id(req))) return { ok: false }; closets.close(id(req)); return { ok: access.removeSpace(id(req), sessionOf(req).person) }; } }),
    route({ method: "delete", path: "/admin/people/:id", name: "removeAccount", about: "Removes an account that owns no closet", group: "Server", who: "admin", reply: C.Ok, refuses: [400], run: ({ req }) => { if (id(req) === sessionOf(req).person.id) throw new Refused("אי אפשר להסיר את עצמך כאן"); access.removeAccount(id(req)); return { ok: true }; } }),
  ];
  return [...signing, ...clothes, ...wearing, ...people, ...admin];
}

/** The day of the newest copy of the data, or null. */
function lastBackup(dataDir: string): string | null {
  try { return readdirSync(join(dataDir, "backups")).map((n) => /^daily-(\d{4}-\d{2}-\d{2})/.exec(n)?.[1] ?? "").sort().at(-1) || null; } catch { return null; }
}
