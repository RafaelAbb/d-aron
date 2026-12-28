// What a review of the code managed to do once. Each of these stays closed.
import { request } from "node:http";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { nextOf } from "../src/site/api.ts";
import { agent, closet, fakeCleaner, photo, PASSWORD, server, SHIRT, type Browser } from "./helpers.ts";

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms)), NEW = "another long password";
const resetPath = async (s: Awaited<ReturnType<typeof closet>>, id: string) => new URL((await s.owner.ok("POST", `/admin/people/${id}/reset`)).link).pathname;

/** A request whose body arrives in two parts: `between` runs after the headers and the first part were read. */
async function slowly(base: string, method: string, path: string, headers: Record<string, string>, body: string, between: () => Promise<unknown>) {
  const r = request(base + path, { method, headers: { ...headers, "content-length": String(Buffer.byteLength(body)) } });
  const answer = new Promise<{ status: number; text: string }>((ok, no) => { r.on("error", no); r.on("response", (x) => { let t = ""; x.on("data", (d) => { t += d; }); x.on("end", () => ok({ status: x.statusCode!, text: t })); }); });
  r.write(body.slice(0, 5)); await pause(80);
  await between();
  r.end(body.slice(5));
  return answer;
}
const cookie = (b: Browser) => [...b.cookies].map(([k, v]) => `${k}=${v}`).join("; ");

describe("someone who knows the old password", () => {
  it("does not stay signed in after a reset, however many times they try during it", async () => {
    const s = await closet(), n = await s.neighbour("victim"), { person } = await n.ok("GET", "/me"), thieves = Array.from({ length: 12 }, () => s.browser());
    const link = await resetPath(s, person.id), tries = thieves.map(async (b, i) => { await pause(i * 25); return b.call("POST", "/sign-in", { email: person.email, password: PASSWORD }); });
    await pause(60);
    await s.browser().ok("POST", link, { password: NEW });
    await Promise.all(tries);
    for (const b of thieves) expect((await b.call("GET", "/me")).status).toBe(401);
  });
  it("cannot put their own password over the new one, nor cancel the link", async () => {
    const s = await closet(), n = await s.neighbour("victim"), { person } = await n.ok("GET", "/me");
    await n.ok("PUT", "/me/password", { current: PASSWORD, next: PASSWORD });
    const link = await resetPath(s, person.id);
    await n.ok("PUT", "/me/password", { current: PASSWORD, next: PASSWORD }); // the link still works after this
    const [mine] = await Promise.all([n.call("PUT", "/me/password", { current: PASSWORD, next: "the thief's password" }), pause(20).then(() => s.browser().ok("POST", link, { password: NEW }))]);
    expect(mine.status === 200 || mine.status === 403 || mine.status === 401).toBe(true);
    expect((await s.browser().call("POST", "/sign-in", { email: person.email, password: NEW })).status).toBe(200);
    expect((await s.browser().call("POST", "/sign-in", { email: person.email, password: "the thief's password" })).status).toBe(401);
  });
  it("cannot finish a request that began before the reset", async () => {
    const s = await closet(), n = await s.neighbour("victim"), { person } = await n.ok("GET", "/me"), link = await resetPath(s, person.id);
    const r = await slowly(s.base, "POST", "/api/v1/closet/agents", { origin: s.base, cookie: cookie(n), "content-type": "application/json" }, JSON.stringify({ name: "left behind" }), () => s.browser().ok("POST", link, { password: NEW }));
    expect(r.status).toBe(401);
  });
});

it("someone who changes their password also ends the agents that the old one may have made, unless they say not to", async () => {
  const s = await closet(), a = await s.key();
  await s.owner.ok("PUT", "/me/password", { current: PASSWORD, next: NEW, agents: "keep" });
  expect((await a.rpc("tools/list", {})).status).toBe(200);
  await s.owner.ok("PUT", "/me/password", { current: NEW, next: PASSWORD });
  expect((await a.rpc("tools/list", {})).status).toBe(401);
});
it("a password that everybody tries first is refused", async () => {
  const s = await closet();
  for (const next of ["🐶🐱🐭🐹🐰🦊", "!@#$%^&*()_+"]) expect((await s.owner.call("PUT", "/me/password", { current: next === "🐶🐱🐭🐹🐰🦊" ? PASSWORD : "🐶🐱🐭🐹🐰🦊", next })).status, next).toBe(200);
  await s.owner.ok("PUT", "/me/password", { current: "!@#$%^&*()_+", next: PASSWORD });
  for (const next of ["1234567890", "Password123", "aaaaaaaaaaaa", "qwertyuiop", "01/01/2001"]) expect((await s.owner.call("PUT", "/me/password", { current: PASSWORD, next })).body.detail, next).toContain("קלה מדי");
});
it("an agent that was disconnected while its photo was being cleaned adds nothing", async () => {
  let go: () => void = () => undefined; const held = new Promise<void>((ok) => { go = ok; });
  const s = await closet({ cleaner: { name: "slow", cut: async (p, x) => { await held; return fakeCleaner.cut(p, x); } } }), k = await s.key({ edit: true }), bytes = Buffer.from(await photo());
  const link = new URL((await k.use("add_garment", SHIRT)).upload.orSendTheFile.url).pathname, r = k.use("add_garment", { ...SHIRT, photo: bytes.toString("base64") }), u = fetch(s.base + link, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: bytes });
  await pause(200);
  await s.owner.ok("DELETE", `/closet/agents/${(await s.owner.ok("GET", "/closet/people")).agents[0].id}`);
  go();
  expect((await r).error).toContain("disconnected");
  expect((await u).status).toBe(404);
  const { garments } = await s.owner.ok("GET", "/closet");
  expect(garments.map((g: { state: string; photo: unknown }) => [g.state, g.photo])).toEqual([["waiting", null]]);
});

describe("a guest who was taken out", () => {
  it("cannot finish a call that their agent began, and never gets more than a guest", async () => {
    const s = await closet(), g = await s.guest(), k = await s.key({}, g), { person } = await g.ok("GET", "/me");
    await s.add({ note: "פרטי" });
    const r = await slowly(s.base, "POST", "/mcp", { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${k.key}` }, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_garments", arguments: {} } }), () => s.owner.ok("DELETE", `/closet/people/${person.id}`));
    expect(r.status).toBe(401);
    expect(r.text).not.toContain("פרטי");
  });
  it("saw nothing that left the closet while they were in", async () => {
    const s = await closet(), g = await s.guest(), k = await s.key({}, g), out = await s.add();
    await s.owner.ok("PATCH", `/garments/${out.id}`, { state: "out" });
    expect((await k.use("list_garments", { state: "out" })).garments).toEqual([]);
  });
});

describe("a stranger", () => {
  it("cannot keep a person out by trying their mail, and a home with IPv6 counts as one", async () => {
    const s = await closet({ config: { proxies: 1 } }), from = (ip: string) => ({ "x-forwarded-for": ip }), email = "owner@example.com", b = s.browser();
    for (let i = 0; i < 12; i++) await b.call("POST", "/sign-in", { email, password: "wrong wrong wrong" }, from("203.0.113.5"));
    expect((await b.call("POST", "/sign-in", { email, password: PASSWORD }, from("203.0.113.5"))).status).toBe(429);
    expect((await b.call("POST", "/sign-in", { email, password: PASSWORD }, from("198.51.100.7"))).status).toBe(200);
    const codes: number[] = [];
    for (let i = 0; i < 14; i++) codes.push((await b.call("POST", "/sign-in", { email: `x${i}@example.com`, password: "wrong wrong wrong" }, from(`2001:db8:1:2::${i + 1}`))).status);
    expect(codes.at(-1)).toBe(429);
  });
  it("cannot use an invitation to ask who has an account", async () => {
    const s = await closet(), link = new URL((await s.owner.ok("POST", "/closet/invitations", { name: "x" })).link).pathname, codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await s.browser().call("POST", link, { name: "x", email: "owner@example.com", password: PASSWORD })).status);
    expect(codes[0]).toBe(409);
    expect(codes.at(-1)).toBe(429);
  });
  it("gets one account from two uses of the same mail at the same moment, and a plain refusal for the other", async () => {
    const s = await closet(), links = await Promise.all([1, 2].map(async () => new URL((await s.owner.ok("POST", "/closet/invitations", { name: "x" })).link).pathname));
    expect((await Promise.all(links.map((l) => s.browser().call("POST", l, { name: "x", email: "twice@example.com", password: PASSWORD })))).map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe("an app that wants to connect", () => {
  const SITE = "http://localhost:4321", challenge = createHash("sha256").update("x").digest("base64url");
  const setUp = async () => { const s = await closet({ config: { publicUrl: new URL(SITE) } }), register = (redirect_uris: string[], more: object = {}) => fetch(`${s.base}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris, client_name: "App", ...more }) }); return { s, register }; };
  it("goes back only to https, this device, or a scheme of its own, and the page says which", async () => {
    const { s, register } = await setUp();
    for (const u of ["evilapp://app.example/x", "intent://app.example/#Intent;scheme=evil;end", "ftp://app.example/x", "about:blank", "mailto:x@example.com", "https://app.example@evil.example/x"]) expect((await register([u])).status, u).toBe(400);
    expect((await register(Array.from({ length: 6 }, (_, i) => `https://app.example/${i}`))).status).toBe(400);
    for (const [u, says] of [["https://app.example/back", "app.example"], ["http://localhost:9/back", "אפליקציה במכשיר הזה (localhost:9)"], ["com.example.app://app.example/back", "אפליקציה במכשיר הזה (com.example.app:)"]] as const) {
      const c = await (await register([u], { client_name: "A\u2066p\u200bp\u061c", logo_uri: `https://x.example/${"y".repeat(5000)}` })).json() as { client_id: string; client_secret?: string };
      expect(c.client_secret).toBeUndefined();
      const r = await fetch(`${s.base}/authorize?${new URLSearchParams({ response_type: "code", client_id: c.client_id, redirect_uri: u, code_challenge: challenge, code_challenge_method: "S256" })}`, { redirect: "manual" });
      expect(await s.owner.ok("GET", r.headers.get("location")!)).toMatchObject({ app: "App", returnsTo: says });
    }
  });
  it("sends nobody on before a person answered", async () => {
    const { s, register } = await setUp(), c = await (await register(["https://evil.example/phish"])).json() as { client_id: string };
    for (const q of [{}, { response_type: "token" }, { response_type: "code" }, { response_type: "code", code_challenge: challenge, code_challenge_method: "plain" }]) {
      const r = await fetch(`${s.base}/authorize?${new URLSearchParams({ client_id: c.client_id, redirect_uri: "https://evil.example/phish", ...q } as Record<string, string>)}`, { redirect: "manual" });
      expect([r.status, r.headers.get("location")]).toEqual([400, null]);
    }
  });
  it("does not work from a page of another site, whatever key it holds", async () => {
    const s = await closet(), k = await s.key();
    expect((await fetch(`${s.base}/mcp`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json", authorization: `Bearer ${k.key}` }, body: "{}" })).status).toBe(403);
  });
});

it("a wrong setting stops the server, and does not quietly make it weaker", async () => {
  const { loadConfig } = await import("../src/server/config.ts");
  expect(() => loadConfig({ DARON_PUBLIC_URL: "http://closet.example.com" })).toThrow(/https/);
  await expect(server({ config: { authSecret: "short" } })).rejects.toThrow(/32/);
});
it("letters that cannot be seen do not reach a name or a note", async () => {
  const s = await closet();
  for (const x of ["\u200b", "\u{e0041}", "\u2028", "\u0085", "\u202e", "\u2066"]) expect((await s.owner.call("POST", "/garments", { ...SHIRT, note: `a${x}b` })).status, x.codePointAt(0)!.toString(16)).toBe(422);
  await s.owner.ok("POST", "/garments", { ...SHIRT, note: "👩‍👧 שורה\nועוד" });
  expect((await agent(s.base, (await s.key()).key).use("list_garments")).count).toBe(1);
});

it("trying someone's mail from very many addresses does not keep them out where they signed in before", async () => {
  const s = await closet({ config: { proxies: 1 } }), sign = (ip: string, password: string) => s.browser().fetch("POST", "/api/v1/sign-in", { email: "owner@example.com", password }, { "x-forwarded-for": ip }).then((r) => r.status);
  expect(await sign("203.0.113.7", PASSWORD)).toBe(200);
  for (let n = 0; n < 10; n++) await Promise.all(Array.from({ length: 10 }, () => sign(`2001:db8:0:${n}::1`, "wrong wrong wrong")));
  expect(await sign("198.51.100.4", PASSWORD)).toBe(429);
  expect(await sign("203.0.113.7", PASSWORD)).toBe(200);
}, 60_000);
it("a page of another site does not use up its visitor's tries", async () => {
  const s = await closet(), b = s.browser();
  for (let i = 0; i < 12; i++) expect((await b.fetch("GET", `/api/v1/uploads/x${i}`, undefined, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await b.call("POST", "/sign-in", { email: "owner@example.com", password: PASSWORD })).status).toBe(200);
});
it("signing in leads only to an address of this site", () => {
  const go = (n: string) => new URL(nextOf(`?next=${encodeURIComponent(n)}`, "https://closet.example.com"), "https://closet.example.com/sign-in").origin;
  for (const n of ["/.//evil.example", "/..//evil.example", "/%2e//evil.example", "//evil.example", "https://closet.example.com//evil.example", "https://evil.example/", "javascript:alert(1)", "\\\\evil.example"]) expect(go(n), n).toBe("https://closet.example.com");
  expect(nextOf("?next=/invite/x", "https://closet.example.com")).toBe("https://closet.example.com/invite/x");
});
it("text cannot be hidden in a note for an agent to read", async () => {
  const s = await closet(), g = await s.add();
  for (const c of ["\u{E0101}", "\uFE01", "\u3164", "\u200d\u200e\u200f\u200d", "\ufe0f\ufe0f"]) expect((await s.owner.call("PATCH", `/garments/${g.id}`, { note: `x${c}y` })).status, escape(c)).toBe(422);
  expect((await s.owner.call("PATCH", `/garments/${g.id}`, { note: "👩\u200d💻 ❤\ufe0f\u200d🔥 שלום\u200f (a)\nב" })).status).toBe(200);
});
