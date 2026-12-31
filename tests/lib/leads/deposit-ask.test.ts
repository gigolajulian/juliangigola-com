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
