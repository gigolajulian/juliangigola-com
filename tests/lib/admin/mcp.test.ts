import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_EMAIL, forgetAccessKeys, viaAccess } from "@/lib/admin/access";
import { answer, mcpWho, TOOLS } from "@/lib/admin/mcp";
import { mcpHostOnly } from "@/lib/edge/mcp-host";

/* The JG Desk connector's safety rules: its own sign-in only, its own host only, a fixed list of tools. */

const TEAM = "https://jg.cloudflareaccess.com";
const env = { ACCESS_TEAM: "jg", ACCESS_AUD: "aud-site", MCP_ACCESS_AUD: "aud-mcp", ACCESS_SERVICE_ID: "qa-id", ACCESS_DRAFT_ID: "draft-id" };
const URL_ = "https://mcp.juliangigola.com/api/admin/mcp";
const now = () => Math.floor(Date.now() / 1000);
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
let pair: CryptoKeyPair;

async function sign(claims: Record<string, unknown>) {
  const head = enc({ alg: "RS256", kid: "k1", typ: "JWT" });
  const body = enc({ iss: TEAM, aud: ["aud-mcp"], email: ADMIN_EMAIL, exp: now() + 600, iat: now(), ...claims });
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${Buffer.from(sig).toString("base64url")}`;
}
const req = async (claims: Record<string, unknown> = {}, o: { url?: string; cookie?: boolean; method?: string } = {}) => {
  const t = await sign(claims);
  return new Request(o.url ?? URL_, { method: o.method ?? "POST", headers: o.cookie ? { cookie: `CF_Authorization=${t}` } : { "cf-access-jwt-assertion": t } });
};

beforeAll(async () => {
  pair = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
});
beforeEach(async () => {
  forgetAccessKeys();
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
  vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u) === `${TEAM}/cdn-cgi/access/certs` ? Response.json({ keys: [jwk] }) : new Response("", { status: 404 }))));
});

describe("the connector's sign-in (mcpWho)", () => {
  it("lets Julian in with the connector's own AUD, in the header", async () => {
    expect(await mcpWho(await req(), env)).toBe(ADMIN_EMAIL);
  });
  it("refuses the /admin AUD, a cookie, a stranger, QA's and the drafts token, and no AUD set", async () => {
    expect(await mcpWho(await req({ aud: ["aud-site"] }), env)).toBeNull();
    expect(await mcpWho(await req({}, { cookie: true }), env)).toBeNull();
    expect(await mcpWho(await req({ email: "stranger@example.com" }), env)).toBeNull();
    expect(await mcpWho(await req({ email: undefined, common_name: "qa-id" }), env)).toBeNull();
    expect(await mcpWho(await req({ email: undefined, common_name: "draft-id" }), env)).toBeNull();
    expect(await mcpWho(await req(), { ...env, MCP_ACCESS_AUD: " " })).toBeNull();
  });
  it("answers only on its own host", async () => {
    expect(await mcpWho(await req({}, { url: "https://juliangigola.com/api/admin/mcp" }), env)).toBeNull();
  });
  it("opens nothing else: its token is refused by the /admin gate", async () => {
    const t = await sign({});
    for (const [path, method] of [["/api/admin/leads", "GET"], ["/api/leads/send", "POST"], ["/api/leads/asks", "PATCH"]])
      expect(await viaAccess(new Request(`https://juliangigola.com${path}`, { method, headers: { "cf-access-jwt-assertion": t } }), env)).toBe(false);
  });
});

describe("the connector's host (mcpHostOnly)", () => {
  it("serves only the connector there, and leaves the main site alone", () => {
    expect(mcpHostOnly(new Request(URL_))).toBeNull();
    for (const p of ["/admin/leads", "/api/admin/leads", "/api/leads/send", "/", "/pay/x.y"]) expect(mcpHostOnly(new Request(`https://mcp.juliangigola.com${p}`))?.status).toBe(404);
    expect(mcpHostOnly(new Request("https://juliangigola.com/admin/leads"))).toBeNull();
    // Access's OAuth discovery, if it ever reaches the Worker.
    expect(mcpHostOnly(new Request("https://mcp.juliangigola.com/.well-known/oauth-protected-resource"))).toBeNull();
  });
});

describe("the connector's tools", () => {
  const ACTIONS = ["set_stage", "set_shoot_date", "add_note", "add_task", "add_reminder", "undo_last"];
  it("is a fixed list: reads, a deposit link, draft quotes and invoices, and the lead actions", () => {
    expect(TOOLS.map((t) => t.name)).toEqual(["whats_waiting", "find_leads", "get_lead", "make_deposit_link", "make_quote", "make_invoice", "list_money", ...ACTIONS]);
    expect(TOOLS.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name)).toEqual(["make_deposit_link", "make_quote", "make_invoice", ...ACTIONS]);
    // Every write says it is only on Julian's own word, and none can be retried blind.
    for (const t of TOOLS.filter((t) => !t.annotations.readOnlyHint)) {
      expect(t.description).toMatch(/Only when Julian himself asks/);
      expect(t.annotations).toMatchObject({ idempotentHint: false, destructiveHint: false });
    }
    expect(TOOLS.some((t) => /send|refund|charge|delete|merge|cancel|trash/i.test(t.name))).toBe(false);
  });
  it("every write says it is only on Julian's own ask, and none is marked destructive", () => {
    for (const t of TOOLS.filter((t) => !t.annotations.readOnlyHint)) {
      expect(t.description).toMatch(/Only when Julian himself asks/);
      expect(t.annotations).toMatchObject({ destructiveHint: false, openWorldHint: false });
      expect((t.inputSchema as { required?: readonly string[] }).required).toContain("lead");
    }
  });
  it("speaks JSON-RPC: initialize, tools/list, unknown tools and methods refused, notifications unanswered", async () => {
    const c = { kv: {} as never, s: {} as never, now: 0 };
    expect(await answer({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, c)).toMatchObject({ result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } });
    expect(await answer({ jsonrpc: "2.0", id: 2, method: "tools/list" }, c)).toMatchObject({ result: { tools: TOOLS } });
    expect(await answer({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "send_email", arguments: {} } }, c)).toMatchObject({ error: { code: -32602 } });
    expect(await answer({ jsonrpc: "2.0", id: 4, method: "resources/list" }, c)).toMatchObject({ error: { code: -32601 } });
    expect(await answer({ jsonrpc: "2.0", method: "notifications/initialized" }, c)).toBeNull();
  });
});
