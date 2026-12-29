// Who may see and do what: the owner, someone invited to look, a neighbour with a closet of their own, the server's
// admin, an agent, and a stranger.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { agent, closet, logged, PASSWORD, photo, server, SHIRT, TODAY } from "./helpers.ts";

type C = Awaited<ReturnType<typeof closet>>;

describe("a new server", () => {
  it("lets the first person in only by the one-time link, and makes them its admin with a closet", async () => {
    const s = await server(), b = s.browser(), who = { name: "ראשונה", email: "first@example.com", password: PASSWORD };
    expect((await b.call("POST", "/setup/set_wrong", who)).status).toBe(404);
    expect(readFileSync(join(s.dataDir, "first-setup.txt"), "utf8")).toContain(s.setupPath!);
    expect(statSync(join(s.dataDir, "first-setup.txt")).mode & 0o077).toBe(0);
    expect((await b.call("POST", s.setupPath!, { ...who, password: "short" })).status).toBe(400);
    await b.ok("POST", s.setupPath!, who);
    expect(await b.ok("GET", "/me")).toMatchObject({ serverAdmin: true, closets: [{ level: "manage", owner: "ראשונה" }] });
    expect((await s.browser().call("POST", s.setupPath!, { ...who, email: "b@example.com" })).status).toBe(404);
    expect(logged.join("\n")).not.toContain(s.setupPath!);
  });
  it("has no open sign-up, not even the library's own address", async () => {
    const s = await closet();
    for (const path of ["/api/auth/sign-up/email", "/api/v1/auth/sign-up/email", "/api/v1/sign-up", "/sign-up/email"]) expect((await s.browser().fetch("POST", path, { name: "x", email: "x@example.com", password: PASSWORD })).status).toBe(404);
    expect(s.accounts.count()).toBe(1);
  });
});

describe("signing in", () => {
  let s: C;
  beforeAll(async () => { s = await closet(); });
  it("says the same for a wrong password and an unknown mail, and slows guessing down, also when it comes all at once", async () => {
    const x = await closet(), go = (email: string, password: string, h = {}) => x.browser().call("POST", "/sign-in", { email, password }, h);
    const wrong = await go("owner@example.com", "not the password"), unknown = await go("who@example.com", "not the password");
    expect([wrong.status, wrong.body]).toEqual([unknown.status, unknown.body]);
    const many = await Promise.all(Array.from({ length: 40 }, () => go("owner@example.com", "wrong wrong")));
    expect(many.filter((r) => r.status === 401).length).toBeLessThanOrEqual(10);
    const late = await go("owner@example.com", PASSWORD, { "x-forwarded-for": "203.0.113.9" }); // a forwarded address is not believed when no proxy was set
    expect([late.status, late.headers.get("retry-after")]).toEqual([429, "600"]);
  });
  it("opens nothing without a session, and refuses writes that come from another site", async () => {
    for (const p of ["/me", "/closet", "/garments/0123456789ab", "/choice", "/history", "/preferences", "/closet/people", "/admin", "/weather", "/cities?name=ab"]) expect((await s.browser().call("GET", p)).status, p).toBe(401);
    for (const h of [{ origin: "https://evil.example", "sec-fetch-site": "cross-site" }, { origin: "", "sec-fetch-site": "" }, { origin: "https://evil.example", "sec-fetch-site": "same-origin" }]) expect((await s.owner.call("PATCH", "/me", { name: "גנב" }, h)).status).toBe(403);
    expect((await s.owner.call("PATCH", "/me", "name=x", { "content-type": "application/x-www-form-urlencoded" })).status).toBe(415);
    expect((await s.owner.ok("GET", "/me")).person.name).toBe("בעלים");
  });
  it("keeps the session cookie from scripts and other sites, and over https only when there is https", async () => {
    const cookie = async (publicUrl: URL | null) => { const x = await closet({ config: { publicUrl } }); return (await x.browser().fetch("POST", "/api/v1/sign-in", { email: "owner@example.com", password: PASSWORD }, publicUrl ? { origin: publicUrl.origin } : {})).headers.getSetCookie().find((c) => c.includes("session_token"))!; };
    expect(await cookie(null)).toMatch(/HttpOnly/i);
    expect(await cookie(new URL("https://closet.example"))).toMatch(/^__Secure-daron\.session_token=.*HttpOnly; Secure; SameSite=Lax/i);
  });
  it("logs what kind of error it was, never what was in the request", async () => {
    const out = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await s.owner.call("PATCH", "/me", '{"name":"my secret", oops')).status).toBe(400);
      expect((await fetch(`${s.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer dar_x" }, body: "{secret" })).status).toBe(401);
      expect(JSON.stringify([out.mock.calls, logged])).not.toContain("secret");
      expect(await (await fetch(`${s.base}/nope`)).text()).not.toMatch(/\/src\/|\.ts|node_modules/);
    } finally { out.mockRestore(); }
  });
  it("replaces a forgotten password by a one-time link, which ends every session and agent", async () => {
    const other = await s.neighbour("forgets"), id = (await other.ok("GET", "/me")).person.id, theirs = await s.key({}, other);
    expect((await other.call("POST", `/admin/people/${id}/reset`)).status).toBe(403);
    const link = new URL((await s.owner.ok("POST", `/admin/people/${id}/reset`)).link).pathname, fresh = s.browser();
    expect((await fresh.ok("GET", link)).name).toBe("forgets");
    await fresh.ok("POST", link, { password: "a whole new password" });
    expect((await other.call("GET", "/me")).status).toBe(401);
    expect((await theirs.rpc("tools/list", {})).status).toBe(401);
    expect((await s.browser().call("POST", link, { password: "once more please" })).status).toBe(404);
  });
});

describe("someone who was invited to look", () => {
  let s: C, g: { id: string; photo: { url: string }; original: { url: string }; clean: { url: string } }, guest: Awaited<ReturnType<C["guest"]>>;
  beforeAll(async () => { s = await closet(); g = await s.add({ note: "הערה פרטית" }); await s.owner.ok("PUT", "/choice", { top: g.id }); await s.owner.ok("PATCH", "/preferences", { instructions: ["הוראה פרטית"] }); guest = await s.guest(); });
  it("sees the clothes and the choice, and not the note, the days, the instructions or the photo behind the picture", async () => {
    const c = await guest.ok("GET", "/closet");
    expect(c).toMatchObject({ level: "view", owner: "בעלים", choice: { top: g.id }, preferences: null, weather: null, history: [], garments: [{ id: g.id, note: "", lastWorn: null, original: null, clean: null }] });
    expect(JSON.stringify(c)).not.toContain("פרטית");
    expect((await guest.fetch("GET", g.photo.url)).status).toBe(200);
    expect((await guest.fetch("GET", g.original.url)).status).toBe(404);
  });
  it("does not see what waits for approval or left the closet", async () => {
    const waiting = await s.owner.ok("POST", "/garments", SHIRT), out = await s.add();
    await s.owner.ok("PUT", `/garments/${waiting.id}/photo`, await photo());
    await s.owner.ok("PATCH", `/garments/${out.id}`, { state: "out" });
    expect((await guest.ok("GET", "/closet")).garments).toHaveLength(1);
    for (const x of [waiting.id, out.id]) expect((await guest.call("GET", `/garments/${x}`)).status).toBe(404);
    expect((await guest.fetch("GET", out.photo.url)).status).toBe(404);
  });
  it("cannot change anything, nor see who else is there", async () => {
    const tries: [string, string, unknown?][] = [["POST", "/garments", SHIRT], ["PATCH", `/garments/${g.id}`, { name: "x" }], ["DELETE", `/garments/${g.id}`], ["PUT", `/garments/${g.id}/photo`, await photo()], ["POST", `/garments/${g.id}/photo/fix`, {}], ["PATCH", `/garments/${g.id}/photo`, { show: "original" }], ["POST", `/garments/${g.id}/merge`, { into: g.id }],
      ["PUT", "/choice", {}], ["PUT", `/history/${TODAY}`, {}], ["DELETE", `/history/${TODAY}`], ["PATCH", "/preferences", { city: "חיפה" }], ["GET", "/preferences"], ["GET", "/history"], ["GET", "/weather"], ["GET", "/cities?name=ab"], ["POST", "/closet/invitations", { name: "x" }], ["DELETE", "/closet/invitations/x"], ["DELETE", `/closet/people/${s.me.person.id}`], ["PATCH", "/closet/agents/x", { edit: true, photos: true }], ["GET", "/admin"], ["POST", "/admin/invitations", { name: "x" }], ["POST", "/cutouts", await photo()]];
    for (const [m, p, b] of tries) expect((await guest.call(m, p, b)).status, `${m} ${p}`).toBe(403);
    expect(await guest.ok("GET", "/closet/people")).toMatchObject({ people: [], invitations: [], agents: [] });
  });
  it("has agents that see no more than they do", async () => {
    const a = await s.key({}, guest);
    expect((await a.tools()).sort()).toEqual(["get_choice", "list_garments"]);
    const seen = JSON.stringify([await a.use("list_garments"), await a.use("get_choice")]);
    expect(seen).toContain(g.id);
    for (const w of ["פרטית", "daysSinceWorn", "weather", "suitsTheDay", "noLayer", "notForToday"]) expect(seen).not.toContain(w);
    expect((await guest.call("PATCH", `/closet/agents/${a.id}`, { edit: true, photos: true })).status).toBe(403);
    await s.owner.ok("PATCH", `/closet/agents/${a.id}`, { edit: true, photos: true }); // even the owner cannot give an agent more than its person has
    expect((await a.tools()).sort()).toEqual(["get_choice", "list_garments"]);
  });
  it("is out at once when removed, agents included, and an invitation works once", async () => {
    const x = await s.guest("short"), a = await s.key({}, x), id = (await x.ok("GET", "/me")).person.id;
    await s.owner.ok("DELETE", `/closet/people/${id}`);
    expect((await x.call("GET", "/closet")).status).toBe(403);
    expect((await x.fetch("GET", g.photo.url)).status).toBe(403);
    expect((await a.rpc("tools/list", {})).status).toBe(401);
    const link = new URL((await s.owner.ok("POST", "/closet/invitations", { name: "once" })).link).pathname, join = (n: string) => s.browser().call("POST", link, { name: n, email: `${n}@example.com`, password: PASSWORD });
    expect([(await join("a")).status, (await join("b")).status]).toEqual([200, 404]);
    expect(s.accounts.byEmail("b@example.com")).toBeNull();
  });
});

describe("two closets on one server", () => {
  it("are apart in every way in, and the admin sees only that they exist", async () => {
    const s = await closet(), g = await s.add({ name: "חולצה סודית" }), other = await s.neighbour(), them = await other.ok("GET", "/me");
    expect(them).toMatchObject({ serverAdmin: false, closets: [{ level: "manage" }] });
    expect((await other.ok("GET", "/closet")).garments).toEqual([]);
    expect((await other.call("GET", `/garments/${g.id}`)).status).toBe(404);
    for (const space of [s.space, "0123456789ab", "../x"]) expect((await other.call("GET", "/closet", undefined, { "x-space": space })).status).toBe(403);
    expect((await other.ok("GET", `/closet?space=${s.space}`)).id).toBe(them.closets[0].id); // an address does not choose a closet
    expect((await s.owner.call("GET", "/closet", undefined, { "x-space": them.closets[0].id })).status).toBe(403);
    expect((await (await s.key({ edit: true, photos: true }, other)).use("update_garment", { garment: g.id, name: "x" })).error).toContain("אין בגד כזה");
    const theirs = await s.add({ name: "מעיל סודי" }, null, other), seen = await s.owner.ok("GET", "/admin");
    expect(seen.closets).toHaveLength(2);
    expect(JSON.stringify(seen)).not.toMatch(/סודי|garment/);
    await s.owner.ok("DELETE", `/admin/closets/${them.closets[0].id}`);
    expect((await other.call("GET", "/closet")).status).toBe(403);
    expect((await other.fetch("GET", theirs.photo.url)).status).toBe(403);
    expect(existsSync(join(s.dataDir, "removed-spaces"))).toBe(true);
  });
});

describe("an agent", () => {
  let s: C;
  beforeAll(async () => { s = await closet(); });
  it("starts by reading text only, for 90 days, and gets editing and photos one by one", async () => {
    const a = await s.key(), row = async () => (await s.owner.ok("GET", "/closet/people")).agents.find((k: { id: string }) => k.id === a.id);
    expect((await a.tools()).sort()).toEqual(["draw_set", "get_choice", "get_history", "get_preferences", "list_garments", "match_sets"]);
    expect(Math.round((Date.parse((await row()).expiresAt) - Date.now()) / 86_400_000)).toBe(90);
    await s.owner.ok("PATCH", `/closet/agents/${a.id}`, { edit: false, photos: true });
    expect(await a.tools()).toContain("get_set_photos");
    expect(await a.tools()).not.toContain("add_garment");
    await s.owner.ok("PATCH", `/closet/agents/${a.id}`, { edit: true, photos: false });
    expect(await a.tools()).toContain("add_garment");
    expect((await a.use("get_set_photos", { sets: [["0123456789ab"]] })).error).toBeTruthy();
    await s.owner.ok("DELETE", `/closet/agents/${a.id}`);
    expect((await a.rpc("tools/list", {})).status).toBe(401);
  });
  it("has no tool that deletes, or that touches people, keys or settings, whatever it holds", async () => {
    const a = await s.key({ edit: true, photos: true });
    expect((await a.tools()).filter((t) => /delete|remove|key|invite|member|people|account|password|user|agent|set_preferences|share/i.test(t))).toEqual([]);
  });
  it("is not a person, and a person is not an agent: neither opens the other's door", async () => {
    const a = await s.key({ edit: true, photos: true }), g = await s.add();
    for (const h of [{ authorization: `Bearer ${a.key}` }, { cookie: `daron.session_token=${a.key}` }]) for (const [m, p] of [["GET", "/me"], ["GET", "/closet"], ["DELETE", `/garments/${g.id}`], ["POST", "/closet/agents"]] as const) expect((await s.browser().call(m, p, m === "POST" ? { name: "x" } : undefined, h as never)).status).toBe(401);
    expect((await s.browser().fetch("GET", g.photo.url, undefined, { authorization: `Bearer ${a.key}` })).status).toBe(401);
    expect((await s.owner.fetch("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, { accept: "application/json, text/event-stream" })).status).toBe(401);
    expect((await agent(s.base, decodeURIComponent([...s.owner.cookies.values()][0]!)).rpc("tools/list", {})).status).toBe(401);
  });
  it("is slowed down when it calls without end, and the site keeps working", async () => {
    const x = await closet(), a = await x.key(), r = await Promise.all(Array.from({ length: 260 }, () => a.rpc("tools/list", {})));
    expect(r.filter((y) => y.status === 429).length).toBeGreaterThan(0);
    expect((await x.owner.call("GET", "/closet")).status).toBe(200);
  });
  it("leaves no key or password readable on the disk", async () => {
    const { key } = await s.key(), raw = ["accounts.db", "accounts.db-wal"].map((f) => join(s.dataDir, f)).filter(existsSync).map((f) => readFileSync(f, "latin1")).join("");
    expect(raw).not.toContain(key);
    expect(raw).not.toContain(PASSWORD);
  });
});

it("sends every page with headers that keep other sites and scripts out", async () => {
  const s = await server({ config: { publicUrl: new URL("https://closet.example") } }), r = await fetch(`${s.base}/`);
  expect(r.headers.get("content-security-policy")).toMatch(/default-src 'none'; script-src 'self';.*frame-ancestors 'none'/);
  expect(r.headers.get("strict-transport-security")).toContain("max-age");
  expect([r.headers.get("x-content-type-options"), r.headers.get("referrer-policy"), r.headers.get("x-powered-by")]).toEqual(["nosniff", "no-referrer", null]);
});
