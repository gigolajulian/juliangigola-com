import { describe, expect, it } from "vitest";
import { agoLong } from "@/lib/leads/lead-desk";
import { lastWrote, standingOf } from "@/lib/leads/lead-view";
import type { Lead, LeadEvent } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

/* The top of a lead's page: when they last wrote, and where it stands from the record. Fake people only. */

const now = Date.parse("2026-12-22T20:00:00Z");
const lead = (o: Partial<Lead> = {}): Lead => ({
  email: "noor@example.test",
  name: "Noor Vale",
  stage: "Quoted",
  stageAt: "2026-12-19T20:00:00Z",
  firstAt: "2026-12-10T20:00:00Z",
  lastAt: "2026-12-20T20:00:00Z",
  unread: false,
  events: [],
  ...o,
});
const ev = (kind: LeadEvent["kind"], at: string, o: Partial<LeadEvent> = {}): LeadEvent => ({ kind, at, ...o });

describe("lastWrote", () => {
  const wrote = ev("wrote", "2026-12-18T10:00:00Z");
  it("is their last form or mail, wherever it is kept, never his reply", () => {
    const events = [ev("inquiry", "2026-12-10T10:00:00Z"), ev("replied", "2026-12-20T10:00:00Z")];
    expect(lastWrote(lead({ events }), [])).toBe("2026-12-10T10:00:00Z");
    expect(lastWrote(lead({ events }), [wrote])).toBe(wrote.at);
    expect(lastWrote(lead({ events }), null)).toBe("2026-12-10T10:00:00Z");
  });
  it("says never only when the whole log is in and nothing was dropped", () => {
    const booking = ev("booking", "2026-12-18T10:00:00Z");
    expect(lastWrote(lead({ events: [booking] }), [])).toBeNull();
    expect(lastWrote(lead({ events: [booking] }), null)).toBeUndefined();
    expect(lastWrote(lead({ events: Array(50).fill(booking) }), [])).toBeUndefined();
  });
});

it("agoLong counts as the rows do, in words", () => {
  const at = (ms: number) => agoLong(new Date(Date.now() - ms).toISOString());
  expect([at(0), at(48 * 60e3), at(3 * 3600e3), at(3 * DAY_MS)]).toEqual(["1 minute ago", "48 minutes ago", "3 hours ago", "3 days ago"]);
});

describe("standingOf", () => {
  const says = (o: Partial<Lead>) => standingOf(lead(o), now);
  const invoice = (o = {}) => ({ no: "1226", date: "2026-12-20", at: "2026-12-20T20:00:00Z", lines: [{ desc: "Portraits", qty: 1, rate: 900 }], paid: 200, ...o });

  it.each<[string, Partial<Lead>, string]>([
    ["nothing but a stage", {}, "Noor has been at Quoted since Dec 19."],
    ["a kind it knows", { kind: "portrait" }, "Noor has been at Quoted since Dec 19, for portraits."],
    ["a kind it does not", { kind: "something odd" }, "Noor has been at Quoted since Dec 19."],
    ["no name", { name: "noor@example.test" }, "They have been at Quoted since Dec 19."],
    ["last year", { stageAt: "2025-12-19T20:00:00Z" }, "Noor has been at Quoted since Dec 19, 2025."],
    ["left the booking", { stage: "Inquiry", abandoned: { slug: "portrait", at: "2026-12-20T20:00:00Z" } }, "They left the booking on Dec 20."],
    ["they said no", { outcome: "lost", outcomeAt: "2026-12-21T20:00:00Z", lostReason: "Price" }, "They said no at Quoted on Dec 21. Reason: Price."],
    ["he said no", { outcome: "declined" }, "You said no at Quoted."],
    ["the old Lost", { stage: "Lost" }, "This was lost on Dec 19."],
  ])("the first sentence: %s", (_, o, text) => expect(says(o)).toBe(text));

  it.each<[string, Partial<Lead>, string]>([
    ["a price", { quote: 950 }, "The quoted price is $950."],
    ["a quote sent", { quotes: [{ ...invoice({ no: "Q1226" }), sentAt: "2026-12-20T20:00:00Z" }] }, "Quote Q1226 went out Dec 20."],
    ["a yes", { quoteYes: "2026-12-21T20:00:00Z" }, "They said yes on Dec 21."],
    ["a deposit", { events: [ev("payment", "2026-12-20T20:00:00Z", { ref: "pi_1", note: "Deposit", amount: 100 })] }, "The deposit is paid."],
    ["a gift", { deposit: "https://stripe.test/pi_1", paidInFull: "gift" }, "A gift paid for the session in full."],
    ["money owed", { quote: 950, invoices: [invoice()] }, "Invoiced $900, $700 still owed."],
    ["money in", { invoices: [invoice({ paidAt: "2026-12-21T20:00:00Z" })] }, "Invoiced $900, paid in full."],
    ["a call to come", { when: "2027-01-05T18:00:00Z", events: [ev("call", "2026-12-20T20:00:00Z", { ref: "c1" })] }, "The call is on Jan 5, 2027."],
    ["a session gone", { when: "2026-12-21T18:00:00Z", events: [ev("booking", "2026-12-20T20:00:00Z", { ref: "b1" })] }, "The session was on Dec 21."],
    ["a booking the last events no longer name", { when: "2026-12-21T18:00:00Z" }, "The booking was on Dec 21."],
    ["his own date", { when: "2026-12-21T18:00:00Z", shootOn: "2026-12-30" }, "The shoot is on Dec 30."],
    ["a contract", { contract: "Signed" }, "The contract is signed."],
    ["edits due", { deliver: { due: "2026-12-30", count: 20 } }, "20 edits are due Dec 30."],
  ])("then %s", (_, o, text) => expect(says(o)).toBe(`Noor has been at Quoted since Dec 19. ${text}`));

  it("calls a deposit paid only while this job's money is in", () => {
    const deposit = "https://stripe.test/pi_1";
    const paid = ev("payment", "2026-12-20T20:00:00Z", { ref: "pi_1", note: "Deposit", amount: 100 });
    const back = ev("refund", "2026-12-21T20:00:00Z", { ref: "refund-pi_1-1", amount: 100 });
    expect(says({ deposit })).not.toContain("deposit");
    expect(says({ deposit, events: [paid, back] })).not.toContain("deposit");
    // The refund may be on the whole log only.
    expect(standingOf(lead({ deposit, events: [paid] }), now, [back])).not.toContain("deposit");
  });

  it("says who wrote last only when it was him", () => {
    const at = new Date(Date.now() - 3 * DAY_MS).toISOString();
    expect(says({ events: [ev("replied", at)] })).toMatch(/ You wrote last, 3 days ago\.$/);
    expect(says({ events: [ev("wrote", at)] })).not.toContain("wrote");
  });

  it("never carries his notes, their address or their number", () => {
    const text = says({ notes: "Private.", phone: "+15550100", ig: "@noor", company: "Vale Co", snippet: "Hello" });
    expect(text).toBe("Noor has been at Quoted since Dec 19.");
  });
});
