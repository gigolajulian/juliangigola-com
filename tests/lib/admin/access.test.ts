import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_EMAIL, DRAFTER, forgetAccessKeys, SERVICE, verifyAccess, viaAccess } from "@/lib/admin/access";
import { isAdmin } from "@/lib/admin/vouch";
import { allowed } from "@/lib/admin/github-repo";

/* The Cloudflare Access check on /admin: a real RS256 key pair, the certs endpoint stubbed. */

const TEAM = "https://jg.cloudflareaccess.com";
const AUD = "aud-site";
const env = { ACCESS_TEAM: "jg", ACCESS_AUD: `${AUD}, aud-preview` };
const now = () => Math.floor(Date.now() / 1000);

let pair: CryptoKeyPair;
let other: CryptoKeyPair;
const gen = () =>
  crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  ) as Promise<CryptoKeyPair>;
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

async function sign(claims: Record<string, unknown>, { alg = "RS256", key = pair.privateKey } = {}) {
  const head = enc({ alg, kid: "k1", typ: "JWT" });
  const body = enc({ iss: TEAM, aud: [AUD], email: ADMIN_EMAIL, exp: now() + 600, iat: now(), ...claims });
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${Buffer.from(sig).toString("base64url")}`;
}

beforeAll(async () => {
  pair = await gen();
  other = await gen();
});

beforeEach(async () => {
  forgetAccessKeys();
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) =>
      String(u) === `${TEAM}/cdn-cgi/access/certs` ? Response.json({ keys: [jwk] }) : new Response("", { status: 404 }),
    ),
  );
});

describe("verifyAccess", () => {
  it("lets a valid token through", async () => {
    expect(await verifyAccess(await sign({}), env)).toBe(ADMIN_EMAIL);
    // The previews' AUD is the second one in the list.
    expect(await verifyAccess(await sign({ aud: "aud-preview" }), env)).toBe(ADMIN_EMAIL);
  });

  it("lets in an address from ADMIN_EMAILS, any case, and no one else", async () => {
    const more = { ...env, ADMIN_EMAILS: " other@example.com , second@example.com" };
    expect(await verifyAccess(await sign({ email: "Other@Example.com" }), more)).toBe("Other@Example.com");
    expect(await verifyAccess(await sign({ email: "second@example.com" }), more)).toBe("second@example.com");
    expect(await verifyAccess(await sign({ email: "HELLO@juliangigola.com" }), more)).toBe("HELLO@juliangigola.com");
    expect(await verifyAccess(await sign({ email: "stranger@example.com" }), more)).toBeNull();
    // Unset or empty entries let in nobody extra.
    expect(await verifyAccess(await sign({ email: "other@example.com" }), env)).toBeNull();
    expect(await verifyAccess(await sign({ email: "" }), { ...env, ADMIN_EMAILS: " , " })).toBeNull();
  });

  it("refuses a missing token, or any token when Access is not set up", async () => {
    expect(await verifyAccess(undefined, env)).toBeNull();
    expect(await verifyAccess(await sign({}), {})).toBeNull();
    expect(await verifyAccess(await sign({}), { ACCESS_TEAM: "jg" })).toBeNull();
  });

  it("refuses the wrong AUD", async () => {
    expect(await verifyAccess(await sign({ aud: ["someone-else"] }), env)).toBeNull();
  });

  it("refuses an expired token", async () => {
    expect(await verifyAccess(await sign({ exp: now() - 1 }), env)).toBeNull();
  });

  it("refuses a bad signature, another alg, another issuer, another email", async () => {
    expect(await verifyAccess(await sign({}, { key: other.privateKey }), env)).toBeNull();
    const t = await sign({});
    expect(await verifyAccess(t.slice(0, -4) + "AAAA", env)).toBeNull();
    const [, body] = t.split(".");
    expect(await verifyAccess(`${enc({ alg: "none", kid: "k1" })}.${body}.`, env)).toBeNull();
    expect(await verifyAccess(`${enc({ alg: "HS256", kid: "k1" })}.${body}.${t.split(".")[2]}`, env)).toBeNull();
    expect(await verifyAccess(await sign({ iss: "https://evil.cloudflareaccess.com" }), env)).toBeNull();
    expect(await verifyAccess(await sign({ email: "someone@gmail.com" }), env)).toBeNull();
    expect(await verifyAccess("not.a.jwt", env)).toBeNull();
  });
});

describe("viaAccess", () => {
  const url = "https://juliangigola.com/api/inbox";
  it("takes the header, or the cookie for reads", async () => {
    const t = await sign({});
    expect(await viaAccess(new Request(url, { method: "POST", headers: { "cf-access-jwt-assertion": t } }), env)).toBe(true);
    expect(await viaAccess(new Request(url, { headers: { cookie: `a=b; CF_Authorization=${t}` } }), env)).toBe(true);
  });

  it("takes a cookie-only write from this site's own page only", async () => {
    const t = await sign({});
    const write = (origin?: string) =>
      new Request(url, { method: "PATCH", headers: { cookie: `CF_Authorization=${t}`, ...(origin && { origin }) } });
    expect(await viaAccess(write("https://juliangigola.com"), env)).toBe(true);
    expect(await viaAccess(write("https://evil.example"), env)).toBe(false);
    // admin. and leads. hosts: the page's origin matches the Host it was served on.
    const leads = new Request("https://leads.juliangigola.com/api/leads", {
      method: "POST",
      headers: { cookie: `CF_Authorization=${t}`, origin: "https://leads.juliangigola.com", host: "leads.juliangigola.com" },
    });
    expect(await viaAccess(leads, env)).toBe(true);
    expect(await viaAccess(write(), env)).toBe(false);
  });

  it("is the only way through the admin gate: the old admin key and a GitHub token are refused", async () => {
    const t = await sign({});
    expect(await isAdmin(new Request(url, { headers: { "cf-access-jwt-assertion": t } }), env)).toBe(true);
    expect(await isAdmin(new Request(url, { headers: { "x-admin-key": "key" } }), env)).toBe(false);
    expect(await isAdmin(new Request(url, { headers: { authorization: `Bearer ghp_${"t".repeat(36)}` } }), env)).toBe(false);
    expect(await isAdmin(new Request(url), env)).toBe(false);
  });
});

describe("QA's service token", () => {
  const qa = { ...env, ACCESS_SERVICE_ID: "qa-client.access" };
  const service = () => sign({ email: undefined, common_name: "qa-client.access", aud: ["aud-preview"] });
  it("is recognized only with the right client ID", async () => {
    expect(await verifyAccess(await service(), qa)).toBe(SERVICE);
    expect(await verifyAccess(await service(), env)).toBeNull();
    expect(await verifyAccess(await sign({ email: undefined, common_name: "other" }), qa)).toBeNull();
  });
  it("opens previews, never the live site", async () => {
    const t = await service();
    const at = (url: string) => viaAccess(new Request(url, { headers: { "cf-access-jwt-assertion": t } }), qa);
    expect(await at("https://juliangigola.gigolajulian.workers.dev/api/inbox")).toBe(true);
    expect(await at("https://abc123-juliangigola.gigolajulian.workers.dev/api/inbox")).toBe(true);
    expect(await at("https://juliangigola.com/api/inbox")).toBe(false);
  });

  it("reads only: a write on a preview is refused", async () => {
    const t = await service();
    const call = (method: string) =>
      viaAccess(
        new Request("https://juliangigola.gigolajulian.workers.dev/api/admin/github/git/blobs", {
          method,
          headers: { "cf-access-jwt-assertion": t },
        }),
        qa,
      );
    expect(await call("GET")).toBe(true);
    expect(await call("POST")).toBe(false);
    expect(await call("PATCH")).toBe(false);
  });
});

describe("Claude's drafts-only token", () => {
  const live = { ...env, ACCESS_DRAFT_ID: "claude-drafts.access" };
  const drafts = () => sign({ email: undefined, common_name: "claude-drafts.access" });
  const call = async (path: string, method = "GET", cookie = false) => {
    const t = await drafts();
    const headers: Record<string, string> = cookie ? { cookie: `CF_Authorization=${t}`, origin: "https://juliangigola.com" } : { "cf-access-jwt-assertion": t };
    return viaAccess(new Request(`https://juliangigola.com${path}`, { method, headers }), live);
  };

  it("is recognized only with its own client ID, and is not QA's", async () => {
    expect(await verifyAccess(await drafts(), live)).toBe(DRAFTER);
    expect(await verifyAccess(await drafts(), env)).toBeNull();
    expect(await verifyAccess(await drafts(), { ...env, ACCESS_SERVICE_ID: "claude-drafts.access" })).toBe(SERVICE);
  });

  it("saves a Gmail draft on the live site", async () => {
    expect(await call("/api/leads/draft", "POST")).toBe(true);
  });

  it("holds Muse's Instagram list as suggestions, a POST and nothing wider", async () => {
    expect(await call("/api/admin/dm-suggest", "POST")).toBe(true);
    expect(await call("/api/admin/dm-suggest")).toBe(false);
    expect(await call("/api/admin/dm-deal", "POST")).toBe(true);
    expect(await call("/api/admin/dm-deal")).toBe(false);
    expect(await call("/api/admin/deposit-ask", "POST")).toBe(true);
    expect(await call("/api/admin/deposit-ask")).toBe(false);
    expect(await call("/api/admin/deposit-ask", "PATCH")).toBe(false);
    expect(await call("/api/leads/asks", "POST")).toBe(false);
    expect(await call("/api/leads/asks", "PATCH")).toBe(false);
    expect(await call("/api/leads/import/suggest", "POST")).toBe(false);
    expect(await call("/api/leads/import/dm", "POST")).toBe(false);
  });

  it("opens nothing else: lists, discards, sends, refunds, contracts, exports, money, inbox", async () => {
    expect(await call("/api/leads/draft")).toBe(false);
    expect(await call("/api/leads/draft?id=r1", "DELETE")).toBe(false);
    expect(await call("/api/leads/draft", "POST", true)).toBe(false);
    expect(await call("/api/leads/send", "POST")).toBe(false);
    expect(await call("/api/booking/b1", "POST")).toBe(false);
    expect(await call("/api/booking/b1/desk", "POST")).toBe(false);
    expect(await call("/api/contract")).toBe(false);
    expect(await call("/api/contract", "PUT")).toBe(false);
    expect(await call("/api/export")).toBe(false);
    expect(await call("/api/leads/export", "POST")).toBe(false);
    expect(await call("/api/money")).toBe(false);
    expect(await call("/api/inbox")).toBe(false);
    expect(await call("/api/inbox", "PATCH")).toBe(false);
    expect(await call("/api/leads")).toBe(false);
    expect(await call("/api/admin/github/git/blobs", "POST")).toBe(false);
    expect(await call("/api/admin/github/contents/x")).toBe(false);
  });

  it("reads the leads at /api/admin/leads, the list and one lead, and writes nothing there", async () => {
    expect(await call("/api/admin/leads")).toBe(true);
    expect(await call("/api/admin/leads?id=abc")).toBe(true);
    expect(await call("/api/admin/leads", "HEAD")).toBe(true);
    for (const m of ["PATCH", "POST", "DELETE", "PUT"]) {
      expect(await call("/api/admin/leads", m)).toBe(false);
      expect(await call("/api/leads", m)).toBe(false);
    }
    // Header only: never as a cookie.
    expect(await call("/api/admin/leads", "GET", true)).toBe(false);
    // The leads' other reads stay shut.
    for (const p of ["/api/leads", "/api/leads/csv", "/api/leads/invoices", "/api/leads/log", "/api/leads/stats", "/api/leads/tasks", "/api/admin/leads/x", "/api/admin/leadsx"])
      expect(await call(p)).toBe(false);
  });

  it("is never the hello@ sign-in the send route asks for", async () => {
    expect(await verifyAccess(await drafts(), live)).not.toBe(ADMIN_EMAIL);
  });
});

describe("the GitHub pass-through's allowlist", () => {
  it("forwards only the editor's calls", () => {
    expect(allowed("GET", "contents/content/site.json")).toBe(true);
    expect(allowed("GET", "git/ref/heads/main")).toBe(true);
    expect(allowed("POST", "git/blobs")).toBe(true);
    expect(allowed("PATCH", "git/refs/heads/main")).toBe(true);
    expect(allowed("PATCH", "git/refs/heads/next")).toBe(false);
    expect(allowed("DELETE", "git/refs/heads/main")).toBe(false);
    expect(allowed("PUT", "contents/content/site.json")).toBe(false);
    expect(allowed("GET", "contents/../../orgs")).toBe(false);
    expect(allowed("GET", "collaborators")).toBe(false);
  });
});
