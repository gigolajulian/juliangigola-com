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
    const replied = ev("replied", "2026-12-18T10:00:00Z");
    expect(lastWrote(lead({ events: [replied] }), [])).toBeNull();
    expect(lastWrote(lead({ events: [replied] }), null)).toBeUndefined();
    expect(lastWrote(lead({ events: Array(50).fill(replied) }), [])).toBeUndefined();
  });
  it.each(["added", "booking", "call"] as const)("never says never of a lead whose record starts with %s", (kind) => {
    const e = ev(kind, "2026-12-18T10:00:00Z", { ref: "x1" });
    expect(lastWrote(lead({ events: [e] }), [])).toBeUndefined();
    expect(lastWrote(lead(), [e])).toBeUndefined();
  });
  it("never takes the first DM for the last, nor a day before one he answered", () => {
    const first = ev("inquiry", "2026-12-10T10:00:00Z", { ref: "dm:instagram:t1" });
    const later = (kind: LeadEvent["kind"], at: string) => ev(kind, at, { ref: `dm:instagram:t1:${at}` });
    const dm = (...events: LeadEvent[]) => lastWrote(lead({ dm: "instagram", events }), []);
    expect(dm()).toBeUndefined();
    expect(dm(first)).toBeUndefined();
    expect(dm(first, later("wrote", "2026-12-15T10:00:00Z"))).toBe("2026-12-15T10:00:00Z");
    expect(dm(first, later("wrote", "2026-12-15T10:00:00Z"), later("replied", "2026-12-17T10:00:00Z"))).toBeUndefined();
    // A site lead who also sent a DM: the form is older than the DM, so it is not the last either.
    expect(lastWrote(lead({ events: [ev("inquiry", "2026-12-01T10:00:00Z", { ref: "msg:1" }), first] }), [])).toBeUndefined();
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

  it("leaves out a time nothing on the record booked, and finds a booking on the whole log", () => {
    const when = "2026-12-21T18:00:00Z";
    expect(says({ when })).toBe("Noor has been at Quoted since Dec 19.");
    expect(standingOf(lead({ when }), now, [ev("booking", "2026-12-20T20:00:00Z", { ref: "b1" })])).toContain("The session was on Dec 21.");
    const cancelled = [ev("call", "2026-12-20T20:00:00Z", { ref: "c1" }), ev("cancel", "2026-12-20T21:00:00Z", { ref: "cancel:c1" })];
    expect(says({ when, events: cancelled })).not.toContain("Dec 21");
  });

  it("never calls a refunded invoice paid in full", () => {
    const at = "2026-12-20T21:00:00Z";
    const paid = invoice({ payments: [{ at, amount: 700, how: "Stripe", ref: "pi_9" }] });
    const events = [ev("payment", at, { ref: "pi_9", amount: 700 })];
    const back = ev("refund", "2026-12-21T20:00:00Z", { ref: "refund-pi_9", amount: 700 });
    expect(says({ invoices: [paid], events })).toContain("Invoiced $900, paid in full.");
    expect(says({ invoices: [paid], events: [...events, back] })).toMatch(/ Invoiced \$900\.$/);
    expect(standingOf(lead({ invoices: [paid], events }), now, [back])).toMatch(/ Invoiced \$900\.$/);
    // One from before the invoice was not its money.
    expect(says({ invoices: [paid], events: [{ ...back, at: "2026-12-15T20:00:00Z" }, ...events] })).toContain("paid in full");
  });

  describe("for a client back with a new job", () => {
    const OLD = "2026-11-20T20:00:00Z";
    const NEW = "2026-12-21T20:00:00Z";
    const past = [ev("inquiry", "2026-11-15T20:00:00Z", { ref: "m1" }), ev("stage", "2026-12-01T20:00:00Z", { note: "Delivered" })];
    const again = ev("inquiry", "2026-12-19T20:00:00Z", { ref: "m2" });
    const only = "Noor has been at Quoted since Dec 19.";
    const quoteDoc = (at: string) => ({ ...invoice({ no: "Q1126", at }), sentAt: at });
    // The fact, and what the log says of it when it has a line.
    it.each<[string, (at: string) => Partial<Lead>, (at: string) => LeadEvent[], string]>([
      ["a signed contract", () => ({ contract: "Signed" }), (at) => [ev("contract", at, { ref: "signed:k1" })], "The contract is signed."],
      ["a sent contract", () => ({ contract: "Sent" }), (at) => [ev("mail", at, { mail: { to: "client", kind: "contract" } })], "The contract is sent."],
      ["a gift", () => ({ paidInFull: "gift" }), (at) => [ev("booking", at, { ref: "b1" })], "A gift paid for the session in full."],
      ["an invoice", (at) => ({ invoices: [invoice({ at })] }), () => [], "Invoiced $900, $700 still owed."],
      ["a price", () => ({ quote: 950 }), (at) => [ev("quote", at, { note: "950" })], "The quoted price is $950."],
      ["a quote", (at) => ({ quotes: [quoteDoc(at)] }), () => [], "Quote Q1126 went out Dec 21."],
      ["edits due", () => ({ deliver: { due: "2026-12-30" } }), (at) => [ev("edit", at, { note: "delivery" })], "The edits are due Dec 30."],
      ["a session", (at) => ({ when: at }), (at) => [ev("booking", at, { ref: "b1" })], "The session was on Dec 21."],
    ])("says %s only when it is this job's", (_, fact, trace, text) => {
      const at = (day: string) =>
        says({ ...fact(day), events: [...past, again, ...trace(day)].sort((a, b) => a.at.localeCompare(b.at)) });
      expect(at(OLD)).toBe(only);
      expect(at(NEW)).toBe(`${only} ${text}`);
      // The start of the new job may be on the whole log only.
      expect(standingOf(lead(fact(OLD)), now, [...past, ...trace(OLD), again])).toBe(only);
    });

    it("leaves out what has no date", () => {
      const facts: Partial<Lead> = { kind: "portrait", contract: "Signed", paidInFull: "gift", quote: 950, deliver: { due: "2026-12-30" } };
      expect(says({ ...facts, events: [...past, again] })).toBe(only);
      expect(says({ stage: "Lost", lostReason: "Price", events: [...past, again] })).toBe("This was lost on Dec 19.");
    });

    it("says the stage alone while a full list may have dropped the new job's start", () => {
      const events = Array.from({ length: 50 }, (_, i) => ev("proofs", again.at, { ref: `p${i}` }));
      const l = lead({ contract: "Signed", kind: "portrait", events });
      expect(standingOf(l, now, null)).toBe(only);
      expect(standingOf(l, now, [])).toContain("The contract is signed.");
    });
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
