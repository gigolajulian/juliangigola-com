import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { openLead, writeLead } from "@/lib/leads/lead-store";
import type { Lead } from "@/lib/leads/leads";

/* A deposit link made through Claude's token (`app/api/admin/deposit-ask`): half the quote, written on the lead once, with the mail's words. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
});

const at = "2026-12-26T00:00:00Z";
const david: Lead = {
  email: "d@example.com",
  name: "David Huffaker",
  stage: "Quoted",
  stageAt: at,
  firstAt: at,
  lastAt: at,
  unread: false,
  events: [],
  quotes: [{ no: "Q1", at, date: "2026-12-26", lines: [{ desc: "Two looks", qty: 1, rate: 875 }], paid: 0 }] as never,
};
const post = async (body: object) => {
  const { POST } = await import("@/app/api/admin/deposit-ask/route");
  return POST(new Request("https://juliangigola.com/api/admin/deposit-ask", { method: "POST", body: JSON.stringify(body), headers: { "cf-access-jwt-assertion": KEY } }));
};

describe("POST /api/admin/deposit-ask", () => {
  it("makes half the quote, logs it by Claude, and a retry hands back the same link", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id(david.email);
    await writeLead(kv as never, s, id, david);
    const res = await post({ lead: id });
    expect(res.status).toBe(200);
    const made = await res.json();
    expect([made.ask.amount, made.again, made.to, made.subject]).toEqual([437.5, false, "d@example.com", "Deposit to hold your date"]);
    expect(made.url).toBe(`https://juliangigola.com/pay/${id}.${made.ask.id}`);
    expect(made.text).toContain(made.url);
    const after = (await openLead(kv as never, s, id))!;
    expect(after.asks).toHaveLength(1);
    expect(after.events.at(-1)?.note).toBe("deposit link made by Claude, $437.50");
    const again = await (await post({ lead: id })).json();
    expect([again.again, again.ask.id]).toEqual([true, made.ask.id]);
    expect((await openLead(kv as never, s, id))!.asks).toHaveLength(1);
  });

  it("refuses an unknown lead and a lead with nothing to take half of", async () => {
    const s = (await sealer(LEADS_KEY))!;
    expect((await post({ lead: "nope" })).status).toBe(404);
    const id = await s.id("x@example.com");
    await writeLead(kv as never, s, id, { ...david, email: "x@example.com", quotes: undefined });
    expect((await post({ lead: id })).status).toBe(400);
    expect((await post({ lead: id, amount: 200 })).status).toBe(200);
  });
});
