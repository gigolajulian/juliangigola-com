import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { openLead, writeLead } from "@/lib/leads/lead-store";
import type { Lead } from "@/lib/leads/leads";

/* The connector's endpoint end to end on a fake KV: refused without its sign-in, the reads, one deposit link. The JWT itself is tested in tests/lib/admin/mcp.test.ts. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
vi.mock("@/lib/admin/access", async (real) => {
  const m = await real<typeof import("@/lib/admin/access")>();
  return { ...m, verifyAccess: async (token?: string, env?: { ACCESS_AUD?: string }) => (token === "julian" && env?.ACCESS_AUD === "aud-mcp" ? m.ADMIN_EMAIL : null) };
});
const { POST, GET } = await import("@/app/api/admin/mcp/route");

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, LEADS_KEY, MCP_ACCESS_AUD: "aud-mcp", ACCESS_AUD: "aud-site" };
});

const at = "2026-12-26T00:00:00Z";
const david = { email: "d@example.com", name: "David Huffaker", stage: "Quoted", stageAt: at, firstAt: at, lastAt: at, unread: true, events: [], quotes: [{ no: "Q1", at, date: "2026-12-26", lines: [{ desc: "Two looks", qty: 1, rate: 875 }], paid: 0 }] } as unknown as Lead;
let n = 0;
const rpc = async (method: string, params?: object, o: { token?: string; host?: string; origin?: string } = {}) => {
  const headers: Record<string, string> = { "content-type": "application/json", "cf-access-jwt-assertion": o.token ?? "julian" };
  if (o.origin) headers.origin = o.origin;
  return POST(new Request(`https://${o.host ?? "mcp.juliangigola.com"}/api/admin/mcp`, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) }));
};
const tool = async (name: string, args: object) => JSON.parse((await (await rpc("tools/call", { name, arguments: args })).json()).result.content[0].text);

describe("POST /api/admin/mcp", () => {
  it("refuses without the connector's sign-in, on the main host, and from a web page", async () => {
    expect((await rpc("tools/list", {}, { token: "someone" })).status).toBe(401);
    expect((await rpc("tools/list", {}, { host: "juliangigola.com" })).status).toBe(401);
    expect((await rpc("tools/list", {}, { origin: "https://evil.example" })).status).toBe(403);
    expect((await rpc("tools/list", {}, { origin: "https://claude.ai" })).status).toBe(200);
    const get = (token: string) => GET(new Request("https://mcp.juliangigola.com/api/admin/mcp", { headers: { "cf-access-jwt-assertion": token } }));
    expect((await get("someone")).status).toBe(401);
    expect((await get("julian")).status).toBe(405);
  });

  it("finds a lead, reads it, makes one deposit link and hands it back on a retry", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id(david.email);
    await writeLead(kv as never, s, id, david);
    expect((await tool("find_leads", { words: "huff" })).map((l: { id: string }) => l.id)).toEqual([id]);
    expect((await tool("get_lead", { lead: id })).quote).toMatchObject({ no: "Q1", total: 875 });
    const made = await tool("make_deposit_link", { lead: id });
    expect([made.ask.amount, made.again, made.url]).toEqual([437.5, false, `https://juliangigola.com/pay/${id}.${made.ask.id}`]);
    expect((await tool("make_deposit_link", { lead: id })).again).toBe(true);
    expect((await openLead(kv as never, s, id))!.asks).toHaveLength(1);
  });

  it("adds a note through the connector, logged as Claude's, and undo takes it off; bad input is a tool error", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id(david.email);
    await writeLead(kv as never, s, id, david);
    expect((await tool("add_note", { lead: id, text: "wants film look" })).done).toMatch(/^Note added to David Huffaker\. Nothing was sent\.$/);
    const l = (await openLead(kv as never, s, id))!;
    expect([l.notes, l.events.at(-1)?.by]).toEqual(["wants film look", "claude"]);
    await tool("undo_last", { lead: id });
    expect((await openLead(kv as never, s, id))!.notes).toBeUndefined();
    const bad = await (await rpc("tools/call", { name: "set_stage", arguments: { lead: id, stage: "Booked" } })).json();
    expect(bad.result).toMatchObject({ isError: true });
    const none = await (await rpc("tools/call", { name: "add_task", arguments: { lead: "nope", text: "x" } })).json();
    expect(none.result).toMatchObject({ isError: true, content: [{ text: "No such lead." }] });
  });
});
