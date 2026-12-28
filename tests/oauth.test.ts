// An AI app signs in by itself (OAuth), the way apps on phones and the web do.
import { createHash, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { agent, closet } from "./helpers.ts";

const SITE = "http://localhost:4321";
let s: Awaited<ReturnType<typeof closet>>;
beforeAll(async () => { s = await closet({ config: { publicUrl: new URL(SITE) } }); });
const form = (path: string, v: Record<string, string>) => fetch(s.base + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(v) });
const json = async (r: Response) => (await r.json()) as Record<string, string>;
const register = async (uri: string, name = "An app") => fetch(`${s.base}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [uri], client_name: name, token_endpoint_auth_method: "none" }) });
async function connect(may: { edit?: boolean; photos?: boolean } = {}, name = "An app", by = s.owner) {
  const client = await json(await register("https://app.example/back", name)), verifier = randomBytes(32).toString("base64url");
  const r = await fetch(`${s.base}/authorize?${new URLSearchParams({ response_type: "code", client_id: client.client_id!, redirect_uri: "https://app.example/back", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "st" })}`, { redirect: "manual" });
  const page = r.headers.get("location")!, asked = await by.ok("GET", page), go = new URL((await by.ok("POST", page, { allow: true, ...may })).go);
  return { client, page, asked, go, trade: { grant_type: "authorization_code", client_id: client.client_id!, code: go.searchParams.get("code")!, code_verifier: verifier, redirect_uri: "https://app.example/back" } };
}

describe("an app that signs in", () => {
  it("is approved by a signed-in person, for reading text only unless more was ticked, and the code works once", async () => {
    const c = await connect();
    expect((await s.browser().call("GET", c.page)).status).toBe(401);
    expect(c.asked).toMatchObject({ app: "An app", returnsTo: "app.example" });
    expect([c.go.origin, c.go.searchParams.get("state")]).toEqual(["https://app.example", "st"]);
    expect((await form("/token", { ...c.trade, code_verifier: "wrong".repeat(10) })).status).toBe(400);
    const t = await json(await form("/token", c.trade)), tools = await agent(s.base, t.access_token!).tools();
    expect(tools).toContain("match_sets");
    expect(tools).not.toContain("add_garment");
    expect(tools).not.toContain("get_set_photos");
    expect((await form("/token", c.trade)).status).toBe(400);
  });
  it("gets editing without photos when only editing was ticked, and a guest's app gets neither", async () => {
    const t = await json(await form("/token", (await connect({ edit: true }, "Edits")).trade)), tools = await agent(s.base, t.access_token!).tools();
    expect(tools).toContain("add_garment");
    expect(tools).not.toContain("get_set_photos");
    const g = await json(await form("/token", (await connect({ edit: true, photos: true }, "Guest's", await s.guest())).trade));
    expect((await agent(s.base, g.access_token!).tools()).sort()).toEqual(["get_choice", "list_garments"]);
  });
  it("says where to sign in, shows an app's name as text, and goes back only to a safe address", async () => {
    const r = await agent(s.base, "").rpc("tools/list", {});
    expect(r.headers.get("www-authenticate")).toContain(`${SITE}/.well-known/oauth-protected-resource`);
    expect((await connect({}, "<img src=x onerror=alert(1)>")).asked.app).not.toMatch(/[<>]/);
    for (const u of ["javascript:alert(1)", "http://evil.example/x", "data:text/html,x"]) expect((await register(u)).status).toBe(400);
  });
  it("ends at once when the person removes it, when the app gives it back, and when a used refresh token returns", async () => {
    const c = await connect({}, "Removed"), t = await json(await form("/token", c.trade)), row = (await s.owner.ok("GET", "/closet/people")).agents.find((k: { name: string }) => k.name === "Removed");
    await s.owner.ok("DELETE", `/closet/agents/${row.id}`);
    expect((await agent(s.base, t.access_token!).rpc("tools/list", {})).status).toBe(401);
    expect((await form("/token", { grant_type: "refresh_token", client_id: c.client.client_id!, refresh_token: t.refresh_token! })).status).toBe(400);
    const d = await connect({}, "Given back"), u = await json(await form("/token", d.trade));
    await form("/revoke", { client_id: d.client.client_id!, token: u.refresh_token! });
    expect((await agent(s.base, u.access_token!).rpc("tools/list", {})).status).toBe(401);
    const e = await connect(), first = await json(await form("/token", e.trade)), again = { grant_type: "refresh_token", client_id: e.client.client_id! }, second = await json(await form("/token", { ...again, refresh_token: first.refresh_token! }));
    expect((await agent(s.base, second.access_token!).rpc("tools/list", {})).status).toBe(200);
    expect((await form("/token", { ...again, refresh_token: first.refresh_token! })).status).toBe(400);
    expect((await agent(s.base, second.access_token!).rpc("tools/list", {})).status).toBe(401);
  });
  it("gets a token for this server only", async () => {
    const client = await json(await register("https://app.example/back")), ask = (resource: string) => fetch(`${s.base}/authorize?${new URLSearchParams({ response_type: "code", client_id: client.client_id!, redirect_uri: "https://app.example/back", code_challenge: createHash("sha256").update("x").digest("base64url"), code_challenge_method: "S256", resource })}`, { redirect: "manual" });
    const other = await ask("https://other.example/mcp");
    expect([other.status, other.headers.get("location")]).toEqual([400, null]); // and nobody is sent on to the app before a person answered
    expect((await ask(`${SITE}/mcp`)).headers.get("location")).toMatch(/^\/connect\//);
  });
});

it("nobody is sent on before a person answered, however the request is written, and a code that returns ends what it gave", async () => {
  const id = (await json(await register("https://app.example/back"))).client_id!, good = { response_type: "code", client_id: id, redirect_uri: "https://app.example/back", code_challenge: "a".repeat(43), code_challenge_method: "S256" }, at = (q: string, o: RequestInit = {}) => fetch(`${s.base}/authorize?${q}`, { redirect: "manual", ...o }), q = new URLSearchParams(good).toString();
  for (const more of ["&scope=a&scope=b", "&state=1&state=2", "&resource=a&resource=b"]) expect((await at(q + more)).status, more).toBe(400);
  expect((await at(q, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: id }) })).status).toBe(400);
  expect((await at(q)).headers.get("location")).toMatch(/^\/connect\//);
  const c = await connect({}, "Copied");
  expect((await form("/token", { ...c.trade, resource: "https://other.example/mcp" })).status).toBe(400);
  const d = await connect({}, "Copied again"), t = await json(await form("/token", d.trade));
  expect((await agent(s.base, t.access_token!).rpc("tools/list", {})).status).toBe(200);
  expect((await form("/token", d.trade)).status).toBe(400);
  expect((await agent(s.base, t.access_token!).rpc("tools/list", {})).status).toBe(401);
});
it("empty registrations make room for a real app, and never push out one that is connected", async () => {
  const mine = await connect({}, "Mine"), { db } = s.accounts;
  await form("/token", mine.trade);
  for (let i = 0; i < 600; i++) db.prepare("INSERT INTO oauth_clients VALUES (?, '{}', ?)").run(`empty${i}`, 4_000_000_000 + i);
  expect((await register("https://real.example/back")).status).toBe(201);
  expect(db.prepare("SELECT COUNT(*) n FROM oauth_clients WHERE client_id = ?").get(mine.client.client_id!)).toEqual({ n: 1 });
});
