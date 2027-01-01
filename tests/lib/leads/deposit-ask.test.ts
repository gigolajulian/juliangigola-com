import { describe, expect, it } from "vitest";
import { addDays, askState, checkoutForm, cleanAsk, payToken, readToken, type DepositAsk } from "@/lib/leads/deposit-ask";
import { applyLeadEvent, type Lead } from "@/lib/leads/leads";

const ask: DepositAsk = { id: "0123456789abcdef", at: "2026-12-31T10:00:00Z", amount: 437.5, for: "Deposit to hold Feb 14", covers: ["Two looks, 2 hours"], until: "2027-01-07", rest: 437.5 };
const lead = (stage: Lead["stage"], more: Partial<Lead> = {}): Lead => ({
  email: "d@example.com",
  name: "David",
  stage,
  stageAt: "2026-12-26T00:00:00Z",
  firstAt: "2026-12-20T00:00:00Z",
  lastAt: "2026-12-26T00:00:00Z",
  unread: false,
  events: [],
  asks: [ask],
  ...more,
});
const pay = (ref = "pi_1") => ({ event: { at: "2027-01-02T00:00:00Z", kind: "payment" as const, ref, note: "Deposit", amount: 437.5 }, ask: ask.id });

describe("deposit asks", () => {
  it("checks what the desk posts", () => {
    expect(cleanAsk({ amount: 0.5, for: "x" })).toEqual({ error: "Amount between $1 and $50,000." });
    expect(cleanAsk({ amount: 100, for: "  " })).toEqual({ error: "Say what it's for." });
    expect(cleanAsk({ amount: 437.499, for: " Deposit ", covers: ["a", "", "b", "c", "d", "e"], quote: "Q1226", rest: 437.5 })).toEqual({
      amount: 437.5,
      for: "Deposit",
      covers: ["a", "b", "c", "d"],
      quote: "Q1226",
      rest: 437.5,
    });
  });

  it("reads its state by day", () => {
    expect(askState(ask, "2027-01-07")).toBe("Waiting");
    expect(askState(ask, "2027-01-08")).toBe("Expired");
    expect(askState({ ...ask, canceledAt: "x" }, "2027-01-01")).toBe("Canceled");
    expect(askState({ ...ask, paidAt: "x", until: "2000-01-01" }, "2027-01-01")).toBe("Paid");
    expect(addDays("2026-12-31", 7)).toBe("2027-01-07");
  });

  it("round-trips the pay token and refuses a bad one", () => {
    expect(readToken(payToken("abcDEF123_-xyz", ask.id))).toEqual({ lead: "abcDEF123_-xyz", ask: ask.id });
    expect(readToken("abc.0123")).toBeNull();
    expect(readToken("../x.0123456789abcdef")).toBeNull();
  });

  it("puts the ask and lead on the payment for the webhook", () => {
    const f = checkoutForm(ask, "L1", "d@example.com", "https://x/pay/t");
    // An Instagram or phone lead has no address Stripe would take.
    expect(checkoutForm(ask, "L1", "ig:@someone", "https://x").customer_email).toBeUndefined();
    expect(checkoutForm(ask, "L1", "tel:+14085550100", "https://x").customer_email).toBeUndefined();
    // Closes 30 to 60 minutes out, the same for every open within one half hour (so the idempotency key's params match).
    const now = Date.UTC(2027, 0, 1, 12, 10);
    const e = Number(checkoutForm(ask, "L1", undefined, "https://x", now).expires_at) * 1000 - now;
    expect(e).toBeGreaterThanOrEqual(30 * 60_000);
    expect(e).toBeLessThanOrEqual(60 * 60_000);
    expect(checkoutForm(ask, "L1", undefined, "https://x", now + 60_000).expires_at).toBe(checkoutForm(ask, "L1", undefined, "https://x", now).expires_at);
    expect(f["payment_intent_data[metadata][ask]"]).toBe(ask.id);
    expect(f["payment_intent_data[metadata][lead]"]).toBe("L1");
    expect(f["line_items[0][price_data][unit_amount]"]).toBe("43750");
  });

  it("a paid ask books a quoted lead, once", () => {
    const after = applyLeadEvent(lead("Quoted"), "d@example.com", pay());
    expect(after.stage).toBe("Confirmed");
    expect(after.asks![0]!.paidAt).toBe("2027-01-02T00:00:00Z");
    expect(after.asks![0]!.ref).toBe("pi_1");
    // The webhook again: nothing changes.
    expect(applyLeadEvent(after, "d@example.com", pay())).toBe(after);
  });

  it("never moves a lead back, or one he ended", () => {
    expect(applyLeadEvent(lead("Shot"), "d@example.com", pay()).stage).toBe("Shot");
    expect(applyLeadEvent(lead("Quoted", { outcome: "lost" } as Partial<Lead>), "d@example.com", pay()).stage).toBe("Quoted");
  });
});

describe("a paid deposit link counts toward what is paid", async () => {
  const { paidUpFront, depositOfLead } = await import("@/lib/leads/invoice");
  const ask = { id: "0123456789abcdef", at: "2026-12-31T00:00:00Z", amount: 437.5, for: "Deposit", covers: [], until: "2099-01-01", paidAt: "2027-01-02T00:00:00Z", ref: "pi_A" };
  const pay = (ref: string, amount: number) => ({ at: "2027-01-02T00:00:00Z", kind: "payment", ref, note: "Deposit", amount });
  it("with no session deposit: the link's payment is what was paid up front", () => {
    expect(paidUpFront({ events: [pay("pi_A", 437.5)], asks: [ask] })).toBe(437.5);
  });
  it("two links paid, and a session deposit beside them, each count once", () => {
    const l = { deposit: "https://pay/pi_S", events: [pay("pi_S", 150), pay("pi_A", 437.5), pay("pi_B", 100)], asks: [ask, { ...ask, id: "1123456789abcdef", amount: 100, ref: "pi_B" }] };
    expect(depositOfLead(l)).toBe(150);
    expect(paidUpFront(l)).toBe(687.5);
  });
  it("an unpaid link counts nothing", () => {
    expect(paidUpFront({ events: [], asks: [{ ...ask, paidAt: undefined, ref: undefined }] })).toBe(0);
  });
});

describe("a paid link's amount lives on the ask", async () => {
  const { applyLeadEvent } = await import("@/lib/leads/leads");
  const { paidUpFront } = await import("@/lib/leads/invoice");
  const ask = { id: "5123456789abcdef", at: "2026-12-31T00:00:00Z", amount: 300, for: "Deposit", covers: [], until: "2099-01-01" };
  const start = applyLeadEvent(
    { email: "a@example.com", name: "A", stage: "Quoted", stageAt: "2026-12-20T00:00:00Z", firstAt: "2026-12-20T00:00:00Z", lastAt: "2026-12-20T00:00:00Z", unread: false, events: [], asks: [ask] } as never,
    "a@example.com",
    { event: { at: "2027-01-01T00:00:00Z", kind: "payment", ref: "pi_X", note: "Deposit", amount: 300 }, ask: ask.id },
  );
  it("still counts after 60 newer events push the payment off the log", () => {
    let l = start;
    for (let i = 0; i < 60; i++) l = applyLeadEvent(l, "a@example.com", { event: { at: `2027-01-02T00:00:${String(i).padStart(2, "0")}Z`, kind: "mail", ref: `m${i}` } } as never);
    expect(l.events.some((e) => e.ref === "pi_X")).toBe(false);
    expect(paidUpFront(l)).toBe(300);
  });
  it("a part refund, then the rest, take it down to nothing", () => {
    const half = applyLeadEvent(start, "a@example.com", { event: { at: "2027-01-03T00:00:00Z", kind: "refund", ref: "refund-pi_X-10000", amount: 100 }, ask: ask.id });
    expect(paidUpFront(half)).toBe(200);
    const all = applyLeadEvent(half, "a@example.com", { event: { at: "2027-01-04T00:00:00Z", kind: "refund", ref: "refund-pi_X", amount: 200 }, ask: ask.id });
    expect(paidUpFront(all)).toBe(0);
  });
  it("opening it again makes a new Checkout key", async () => {
    const { checkoutKey } = await import("@/lib/leads/deposit-ask");
    expect(checkoutKey({ ...ask, opened: 1 }, 0)).not.toBe(checkoutKey(ask, 0));
  });
});

describe("a link paid twice, then one payment refunded", async () => {
  const { applyLeadEvent } = await import("@/lib/leads/leads");
  const { paidUpFront, depositOfLead } = await import("@/lib/leads/invoice");
  const ask = { id: "6123456789abcdef", at: "2026-12-31T00:00:00Z", amount: 300, for: "Deposit", covers: [], until: "2099-01-01" };
  const pay = (l: never, ref: string, at: string) => applyLeadEvent(l, "a@example.com", { event: { at, kind: "payment", ref, note: "Deposit", amount: 300 }, ask: ask.id });
  const run = (extra: object) => {
    let l = { email: "a@example.com", name: "A", stage: "Quoted", stageAt: "2026-12-20T00:00:00Z", firstAt: "2026-12-20T00:00:00Z", lastAt: "2026-12-20T00:00:00Z", unread: false, asks: [ask], ...extra } as never;
    l = pay(l, "pi_1", "2027-01-01T00:00:00Z") as never;
    l = pay(l, "pi_2", "2027-01-01T01:00:00Z") as never;
    return applyLeadEvent(l, "a@example.com", { event: { at: "2027-01-02T00:00:00Z", kind: "refund", ref: "refund-pi_2", amount: 300 }, ask: ask.id });
  };
  it("counts the deposit once, not zero", () => {
    const l = run({ events: [] });
    expect(l.asks![0]).toMatchObject({ ref: "pi_1", got: 600, refunded: 300 });
    expect(paidUpFront(l)).toBe(300);
  });
  it("beside a session deposit, neither link payment is taken as the session's", () => {
    const l = run({ deposit: "https://pay/pi_S", events: [{ at: "2026-12-21T00:00:00Z", kind: "payment", ref: "pi_S", note: "Deposit", amount: 150 }] });
    expect(depositOfLead(l)).toBe(150);
    expect(paidUpFront(l)).toBe(450);
  });
});


describe("an ask made by Claude or the desk (askFrom)", async () => {
  const { askFrom, askMail } = await import("@/lib/leads/ask-make");
  const quoted = lead("Quoted", { asks: [], quotes: [{ no: "Q1", at: "2026-12-26T00:00:00Z", date: "2026-12-26", lines: [{ desc: "Two looks", qty: 1, rate: 875 }], paid: 0 }] as never });
  it("takes half the open quote by default, a share, or an amount, and does the sum itself", () => {
    const half = askFrom(quoted, {}, "2026-12-31");
    expect("ask" in half && [half.ask.amount, half.ask.rest, half.ask.quote, half.ask.covers, half.ask.until]).toEqual([437.5, 437.5, "Q1", ["Two looks"], "2027-01-07"]);
    const third = askFrom(quoted, { share: 0.3 }, "2026-12-31");
    expect("ask" in third && third.ask.amount).toBe(262.5);
    const set = askFrom(quoted, { amount: 875 }, "2026-12-31");
    expect("ask" in set && [set.ask.amount, set.ask.rest]).toEqual([875, undefined]);
  });
  it("says why not: no quote and no amount, a bad share, a bad amount", () => {
    expect(askFrom(lead("Replied", { asks: [] }), {}, "2026-12-31")).toEqual({ error: "No quote on this lead. Say the amount." });
    expect(askFrom(quoted, { share: 2 }, "2026-12-31")).toHaveProperty("error");
    expect(askFrom(quoted, { amount: 0 }, "2026-12-31")).toHaveProperty("error");
    expect(askFrom(quoted, { amount: 4375 }, "2026-12-31")).toEqual({ error: expect.stringContaining("More than the quote") });
    expect(askFrom(quoted, { amount: "300" }, "2026-12-31")).toHaveProperty("error");
    expect(askFrom(quoted, { amount: 300, share: 0.5 }, "2026-12-31")).toHaveProperty("error");
  });
  it("keeps three open links at most, and a new quote makes a new link", () => {
    const open = (amount: number) => ({ ...ask, id: `a${amount}`, amount, quote: "Q1", until: "2099-01-01" });
    expect(askFrom({ ...quoted, asks: [open(100), open(200), open(300)] }, {}, "2026-12-31")).toHaveProperty("error");
    expect(askFrom({ ...quoted, asks: [{ ...open(437.5), quote: "Q0" }] }, {}, "2026-12-31")).toMatchObject({ again: false });
  });
  it("hands back the open link of the same amount, so a retry makes no second one", () => {
    const first = askFrom(quoted, {}, "2026-12-31");
    if (!("ask" in first)) throw new Error("no ask");
    const again = askFrom({ ...quoted, asks: [first.ask] }, {}, "2026-12-31");
    expect(again).toEqual({ ask: first.ask, again: true });
    expect(askFrom({ ...quoted, asks: [{ ...first.ask, canceledAt: "2026-12-31T11:00:00Z" }] }, {}, "2026-12-31")).toMatchObject({ again: false });
  });
  it("writes the mail with the link", () => {
    expect(askMail({ name: "David Huffaker" }, ask, "https://x/pay/t")).toContain("Hi David,\n\nHere's the link to pay the deposit to hold Feb 14.");
  });
  it("marks the link sent when hello@ mails it, by its subject", () => {
    const sent = applyLeadEvent(lead("Quoted"), "d@example.com", { event: { at: "2027-01-01T00:00:00Z", kind: "replied", ref: "m1", note: ask.for } });
    expect(sent.asks?.[0].sentAt).toBe("2027-01-01T00:00:00Z");
    const other = applyLeadEvent(lead("Quoted"), "d@example.com", { event: { at: "2027-01-01T00:00:00Z", kind: "replied", ref: "m2", note: "Re: hello" } });
    expect(other.asks?.[0].sentAt).toBeUndefined();
    const reply = applyLeadEvent(lead("Quoted"), "d@example.com", { event: { at: "2027-01-01T00:00:00Z", kind: "replied", ref: "m3", note: `Re: ${ask.for}` } });
    expect(reply.asks?.[0].sentAt).toBe("2027-01-01T00:00:00Z");
    const older = applyLeadEvent(lead("Quoted"), "d@example.com", { event: { at: "2026-12-01T00:00:00Z", kind: "replied", ref: "m4", note: ask.for } });
    expect(older.asks?.[0].sentAt).toBeUndefined();
  });
});
