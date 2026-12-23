import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH, POST } from "@/app/api/contract/route";
import { sealer } from "@/lib/seal";
import { writeLead } from "@/lib/leads/lead-store";
import { readContract, type Contract } from "@/lib/contracts/contract";
import type { Lead } from "@/lib/leads/leads";
import { FakeEmail, FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";

/* A contract waits for a yes to the quote (lib/flags/leadrules.ts). Fake people only. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));
const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const LEAD = "a".repeat(32);
const AT = "2026-12-01T10:00:00Z";
const NO = "They haven't said yes to the quote yet.";
let kv: FakeKV, client: FakeEmail;
const seal = async () => (await sealer(LEADS_KEY))!;
const put = async (o: Partial<Lead>) =>
  writeLead(kv as never, await seal(), LEAD, {
    email: "sam@example.test",
    name: "Sam Rivera",
    stage: "Quoted",
    stageAt: AT,
    firstAt: AT,
    lastAt: AT,
    unread: false,
    quote: 1200,
    events: [],
    ...o,
  });
const admin = (method: string, body?: unknown, query = "") =>
  new Request(`https://juliangigola.com/api/contract${query}`, {
    method,
    headers: { "cf-access-jwt-assertion": KEY },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const make = () => POST(admin("POST", { lead: LEAD }));
const save = (c: Contract, send?: "mail" | "link") =>
  PATCH(admin("PATCH", { id: c.id, to: c.to, text: c.text.replace(/to be set/gi, "agreed"), send }));

beforeEach(() => {
  flag.on = true;
  kv = new FakeKV();
  client = new FakeEmail();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY, CLIENT_EMAIL: client, EMAIL: new FakeEmail() };
});

describe("/api/contract before a yes", () => {
  it("refuses to make one", async () => {
    await put({});
    const res = await make();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: NO });
  });

  it.each<[string, Partial<Lead>]>([
    ["a yes", { quoteYes: AT }],
    ["a booked lead", { stage: "Confirmed" }],
    ["a collab", { deal: "collab" }],
  ])("makes and sends one with %s", async (_, o) => {
    await put(o);
    const { contract } = (await (await make()).json()) as { contract: Contract };
    expect((await save(contract, "mail")).status).toBe(200);
    expect(client.sent).toHaveLength(1);
  });

  it("refuses to mail or link a draft once the yes is gone, but saves and reads it", async () => {
    await put({ quoteYes: AT });
    const { contract } = (await (await make()).json()) as { contract: Contract };
    await put({});
    for (const send of ["mail", "link"] as const) {
      const res = await save(contract, send);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: NO });
    }
    expect(client.sent).toHaveLength(0);
    expect((await readContract(kv as never, await seal(), contract.id))!.sentAt).toBeUndefined();
    expect((await save(contract)).status).toBe(200);
    expect((await GET(admin("GET", undefined, `?lead=${LEAD}`))).status).toBe(200);
    expect((await GET(admin("GET", undefined, `?copy=${contract.id}`))).status).toBe(200);
  });

  it("asks nothing with the flag off", async () => {
    flag.on = false;
    await put({});
    const { contract } = (await (await make()).json()) as { contract: Contract };
    expect((await save(contract, "link")).status).toBe(200);
  });
});
