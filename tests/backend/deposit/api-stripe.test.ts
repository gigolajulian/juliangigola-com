import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/stripe/route";
import { FakeKV, LEADS_KEY } from "../fakes";
import { readLog } from "@/lib/leads/activity-log";
import { sealer } from "@/lib/seal";
const logOf = async (kv: unknown, email: string) => {
  const s = (await sealer(LEADS_KEY))!;
  return readLog(kv as never, s, await s.id(email));
};

/* /api/stripe: Stripe's webhook. Off while a secret is unset, refuses a bad
   signature and a body that is not JSON, and leaves every payment that is
   not the site's own deposit alone. The bookDeposit path is covered in
   api-deposit.test.ts. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const WHSEC = "whsec_test";
async function signed(body: string, at = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WHSEC), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${at}.${body}`));
  return `t=${at},v1=${[...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
const deliver = async (body: string, sig?: string) =>
  POST(
    new Request("https://juliangigola.com/api/stripe", {
      method: "POST",
      body,
      headers: { "stripe-signature": sig ?? (await signed(body)) },
    }),
  );
const event = (object: unknown, type = "payment_intent.succeeded") => JSON.stringify({ type, data: { object } });

let fetched: string[];
beforeEach(() => {
  fetched = [];
  ctx.env = { INBOX: new FakeKV(), STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: WHSEC };
  vi.stubGlobal("fetch", async (u: string) => {
    fetched.push(u);
    return Response.json({});
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/stripe", () => {
  it("is off while a secret is unset", async () => {
    ctx.env = { ...ctx.env, STRIPE_WEBHOOK_SECRET: undefined };
    expect((await deliver("{}")).status).toBe(503);
  });

  it("refuses a missing, wrong or stale signature", async () => {
    const body = event({ id: "pi_TEST1234567890" });
    expect((await deliver(body, "")).status).toBe(401);
    expect((await deliver(body, "t=1,v1=00")).status).toBe(401);
    expect((await deliver(body, await signed(body, Math.floor(Date.now() / 1000) - 3600))).status).toBe(401);
  });

  it("refuses a body that is not JSON, and a success with no intent id", async () => {
    expect((await deliver("not json")).status).toBe(400);
    expect((await deliver(event({ id: "nope" }))).status).toBe(400);
  });

  it("acknowledges other events and other payments without touching Stripe", async () => {
    expect((await deliver(event({ id: "pi_TEST1234567890" }, "charge.dispute.created"))).status).toBe(200);
    expect((await deliver(event({ id: "pi_TEST1234567890", amount: 5000, currency: "usd", metadata: {} }))).status).toBe(200);
    expect(fetched).toEqual([]);
  });

  it("logs another payment on the payer, through the charge when the intent has no address, and never a proof payment", async () => {
    const kv = new FakeKV();
    ctx.env = { ...ctx.env, INBOX: kv, LEADS_KEY };
    vi.stubGlobal("fetch", async (u: string) => (fetched.push(u), Response.json({ billing_details: { email: "pay@example.com" } })));
    await deliver(
      event({
        id: "pi_TEST1234567891",
        amount: 120000,
        amount_received: 120000,
        currency: "usd",
        receipt_email: "a@example.com",
        description: "Invoice 1126",
        metadata: {},
      }),
    );
    await deliver(event({ id: "pi_TEST1234567892", amount: 5000, currency: "usd", latest_charge: "ch_1", metadata: {} }));
    await deliver(
      event({ id: "pi_TEST1234567893", amount: 1500, currency: "usd", receipt_email: "a@example.com", metadata: { proof: "AbCd" } }),
    );
    expect((await logOf(kv, "a@example.com")).map((e) => [e.kind, e.amount])).toEqual([["payment", 1200]]);
    expect((await logOf(kv, "pay@example.com")).map((e) => [e.kind, e.amount])).toEqual([["payment", 50]]);
    expect(fetched).toEqual(["https://api.stripe.com/v1/charges/ch_1"]);
  });

  it("answers 500 so Stripe retries when a payment or refund could not reach the lead", async () => {
    // The charge lookup fails: no address yet, so not done.
    vi.stubGlobal("fetch", async () => Response.json({}, { status: 500 }));
    ctx.env = { ...ctx.env, LEADS_KEY };
    expect((await deliver(event({ id: "pi_TEST1234567895", amount: 5000, latest_charge: "ch_9", metadata: {} }))).status).toBe(500);
    // The lead write fails (no LEADS_KEY to seal it).
    ctx.env = { ...ctx.env, LEADS_KEY: undefined };
    expect((await deliver(event({ id: "pi_TEST1234567896", amount: 5000, receipt_email: "a@example.com", metadata: {} }))).status).toBe(500);
    const charge = { id: "ch_3", payment_intent: "pi_TEST1234567897", amount: 100, amount_refunded: 100, receipt_email: "r@example.com" };
    expect((await deliver(event(charge, "charge.refunded"))).status).toBe(500);
  });

  it("logs a refund made in the dashboard once, however often Stripe delivers it", async () => {
    const kv = new FakeKV();
    ctx.env = { ...ctx.env, INBOX: kv, LEADS_KEY };
    const charge = {
      id: "ch_2",
      payment_intent: "pi_TEST1234567894",
      amount: 10000,
      amount_refunded: 10000,
      receipt_email: "r@example.com",
      refunds: { data: [{ amount: 10000 }] },
    };
    await deliver(event(charge, "charge.refunded"));
    await deliver(event(charge, "charge.refunded"));
    expect((await logOf(kv, "r@example.com")).map((e) => [e.kind, e.amount, e.ref])).toEqual([["refund", 100, "refund-pi_TEST1234567894"]]);
  });

  it("logs a second refund on one charge at its own amount, not the running total", async () => {
    const kv = new FakeKV();
    ctx.env = { ...ctx.env, INBOX: kv, LEADS_KEY };
    const charge = (refunded: number) => ({ id: "ch_3", payment_intent: "pi_TEST1234567895", amount: 30000, amount_refunded: refunded, receipt_email: "r@example.com" });
    const refund = (refunded: number, before: number) =>
      JSON.stringify({ type: "charge.refunded", data: { object: charge(refunded), previous_attributes: { amount_refunded: before } } });
    await deliver(refund(5000, 0));
    await deliver(refund(12000, 5000));
    expect((await logOf(kv, "r@example.com")).map((e) => e.amount)).toEqual([50, 70]);
  });
});

describe("POST /api/stripe, a deposit asked for by link", () => {
  it("lands on the lead and ask it names, whatever address paid, and moves a quoted lead to Confirmed once", async () => {
    const { recordLead, readLead, writeLead } = await import("@/lib/leads/lead-store");
    const kv = new FakeKV();
    ctx.env = { ...ctx.env, INBOX: kv, LEADS_KEY };
    const s = (await sealer(LEADS_KEY))!;
    await recordLead(ctx.env as never, "client@example.com", { event: { at: "2026-12-20T00:00:00Z", kind: "inquiry" }, name: "Client" });
    const id = await s.id("client@example.com");
    const was = (await readLead(kv as never, s, id))!;
    const ask = { id: "0123456789abcdef", at: "2026-12-31T00:00:00Z", amount: 250, for: "Deposit to hold Feb 14", covers: [], until: "2099-01-01" };
    await writeLead(kv as never, s, id, { ...was, stage: "Quoted", asks: [ask] });
    const paid = event({
      id: "pi_TEST1234567899",
      amount: 25000,
      amount_received: 25000,
      currency: "usd",
      receipt_email: "someone-else@example.com",
      metadata: { ask: ask.id, lead: id },
    });
    expect((await deliver(paid)).status).toBe(200);
    expect((await deliver(paid)).status).toBe(200);
    const after = (await readLead(kv as never, s, id))!;
    expect(after.stage).toBe("Confirmed");
    expect(after.asks![0]!.paidAt).toBeTruthy();
    expect(after.events.filter((e) => e.kind === "payment" && e.note === "Deposit" && e.amount === 250)).toHaveLength(1);
    // Nothing went to the other address's lead.
    expect(await readLead(kv as never, s, await s.id("someone-else@example.com"))).toBeNull();
  });

  it("lands on an Instagram lead, which has no address to look it up by", async () => {
    const { readLead, writeLead } = await import("@/lib/leads/lead-store");
    const kv = new FakeKV();
    ctx.env = { ...ctx.env, INBOX: kv, LEADS_KEY };
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id("ig:@someone");
    const ask = { id: "1123456789abcdef", at: "2026-12-31T00:00:00Z", amount: 300, for: "Deposit", covers: [], until: "2099-01-01" };
    const lead = { email: "ig:@someone", name: "@someone", stage: "Quoted", stageAt: "2026-12-20T00:00:00Z", firstAt: "2026-12-20T00:00:00Z", lastAt: "2026-12-20T00:00:00Z", unread: false, events: [], asks: [ask] };
    await writeLead(kv as never, s, id, lead as never);
    const paid = event({ id: "pi_TEST1234567800", amount: 30000, amount_received: 30000, currency: "usd", metadata: { ask: ask.id, lead: id } });
    expect((await deliver(paid)).status).toBe(200);
    const after = (await readLead(kv as never, s, id))!;
    expect(after.asks![0]!.paidAt).toBeTruthy();
    expect(after.stage).toBe("Confirmed");
  });

  it("says so when a link is paid twice, after it was taken back, or for the wrong amount", async () => {
    const { readLead, writeLead } = await import("@/lib/leads/lead-store");
    const kv = new FakeKV();
    const mails: { subject: string }[] = [];
    ctx.env = { ...ctx.env, INBOX: kv, LEADS_KEY, EMAIL: { send: async (m: { subject: string }) => void mails.push(m) } };
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id("pay@example.com");
    const base = { id: "2123456789abcdef", at: "2026-12-31T00:00:00Z", amount: 200, for: "Deposit", covers: [], until: "2099-01-01" };
    const lead = { email: "pay@example.com", name: "Pay", stage: "Quoted", stageAt: "2026-12-20T00:00:00Z", firstAt: "2026-12-20T00:00:00Z", lastAt: "2026-12-20T00:00:00Z", unread: false, events: [] };
    const pay = (pi: string, cents: number) => deliver(event({ id: pi, amount: cents, amount_received: cents, currency: "usd", metadata: { ask: base.id, lead: id } }));
    const subjects: string[] = [];
    for (const [ask, cents, want] of [
      [{ ...base, paidAt: "2026-12-31T01:00:00Z", ref: "pi_TEST0000000001" }, 20000, /^Deposit paid twice:/],
      [{ ...base, canceledAt: "2026-12-31T01:00:00Z" }, 20000, /^Paid on a link you took back:/],
      [base, 15000, /^Deposit paid, wrong amount:/],
    ] as const) {
      await writeLead(kv as never, s, id, { ...lead, asks: [ask] } as never, await readLead(kv as never, s, id));
      mails.length = 0;
      expect((await pay(`pi_TEST00000001${subjects.length}${cents}`, cents)).status).toBe(200);
      subjects.push(mails.map((m) => m.subject).join("|"));
      expect(subjects.at(-1)).toMatch(want);
    }
  });

  it("files a pay link's refund on the lead it names, not the payer's address", async () => {
    const { readLead, writeLead } = await import("@/lib/leads/lead-store");
    const kv = new FakeKV();
    ctx.env = { ...ctx.env, INBOX: kv, LEADS_KEY };
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id("ig:@refund");
    const lead = { email: "ig:@refund", name: "@refund", stage: "Confirmed", stageAt: "2026-12-20T00:00:00Z", firstAt: "2026-12-20T00:00:00Z", lastAt: "2026-12-20T00:00:00Z", unread: false, events: [] };
    await writeLead(kv as never, s, id, lead as never);
    const charge = { id: "ch_1", payment_intent: "pi_TEST1234567811", amount: 20000, amount_refunded: 20000, receipt_email: "other@example.com", metadata: { ask: "3123456789abcdef", lead: id } };
    expect((await deliver(event(charge, "charge.refunded"))).status).toBe(200);
    expect((await readLead(kv as never, s, id))!.events.filter((e) => e.kind === "refund")).toHaveLength(1);
    expect(await readLead(kv as never, s, await s.id("other@example.com"))).toBeNull();
  });
});

