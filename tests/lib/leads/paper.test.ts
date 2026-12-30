import { describe, expect, it } from "vitest";
import { draftOf, makePaper, markSent, mayGo, paperOnDraft, setPrice } from "@/lib/leads/paper";
import type { Invoice, Quote } from "@/lib/leads/invoice";
import { applyLeadEvent, type Lead, type LeadEvent } from "@/lib/leads/leads";

/* The rules for a paper (a quote or an invoice), as cases on a lead value. Fake people only. */

const T = (d: number) => `2026-12-${String(d).padStart(2, "0")}T20:00:00.000Z`;
const lines = [{ desc: "Portraits", qty: 1, rate: 600 }];
const page = { date: "2026-12-10", lines, paid: 0 };
const bill = (o: Partial<Invoice> = {}): Invoice => ({ no: "1226", at: T(10), ...page, ...o });
const quote = (o: Partial<Quote> = {}): Quote => ({ ...bill(), no: "Q1226", ...o });
const lead = (o: Partial<Lead> = {}): Lead => ({ email: "ana@example.com", name: "Ana", stage: "Replied", stageAt: T(1), firstAt: T(1), lastAt: T(1), unread: false, events: [], ...o });
const notes = (l: Lead, kind: LeadEvent["kind"]) => l.events.filter((e) => e.kind === kind).map((e) => e.note);
const made = (r: ReturnType<typeof makePaper>) => {
  if ("error" in r) throw new Error(r.error);
  return r;
};

describe("making a paper", () => {
  it("a new quote is the lead's price, and the yes to the old one goes", () => {
    const l = made(makePaper(lead({ quote: 400, quoteYes: T(5) }), { quote: page, no: "Q1226", at: T(10) }));
    expect(l).toMatchObject({ quote: 600, quotes: [{ no: "Q1226", at: T(10), lines }] });
    expect(l.quoteYes).toBeUndefined();
    expect([notes(l, "quote"), notes(l, "invoice")]).toEqual([["600"], ["Quote Q1226, $600.00"]]);
  });

  it("a price given beside the quote stands", () => {
    expect(made(makePaper(lead(), { quote: page, price: 550, no: "Q1226", at: T(10) })).quote).toBe(550);
  });

  it("a second quote at the same price clears the yes too", () => {
    const l = made(makePaper(lead({ quote: 600, quoteYes: T(5), quotes: [quote()] }), { quote: page, no: "Q1226-2", at: T(11) }));
    expect(l.quoteYes).toBeUndefined();
    expect(l.quotes!.map((q) => q.no)).toEqual(["Q1226", "Q1226-2"]);
  });

  it("an invoice leaves the price and the yes be", () => {
    const l = made(makePaper(lead({ quote: 400, quoteYes: T(5) }), { invoice: { ...page, paid: 100 }, no: "1226", at: T(10) }));
    expect(l).toMatchObject({ quote: 400, quoteYes: T(5), invoices: [{ no: "1226", paid: 100 }] });
    expect(notes(l, "invoice")).toEqual(["1226, $500.00 due"]);
  });

  it("a quote becomes an invoice once, dated that day and due in 7, with the deposit off", () => {
    const b = { due: "2026-12-17" } as Quote["b"];
    const paid = { deposit: "https://dashboard.stripe.com/payments/pi_1", events: [{ at: T(2), kind: "payment" as const, note: "Deposit", amount: 200, ref: "pi_1" }] };
    const l = made(makePaper(lead({ ...paid, quotes: [quote({ b })] }), { from: "Q1226", date: "2026-12-20", no: "1226", at: T(20) }));
    expect(l.invoices).toMatchObject([{ no: "1226", date: "2026-12-20", paid: 200, lines, b: { due: "2026-12-27" } }]);
    expect(l.quotes).toMatchObject([{ no: "Q1226", invoicedAs: "1226" }]);
    expect(notes(l, "invoice")).toEqual(["1226 from quote Q1226, $400.00 due"]);
    expect(makePaper(l, { from: "Q1226", date: "2026-12-20", no: "1226-2", at: T(21) })).toEqual({ error: "That quote is invoice 1226 already.", status: 409 });
  });

  it("refuses a number that is taken, a quote that is not there, and more rows than fit", () => {
    const l = lead({ invoices: [bill()], quotes: [quote({ lines: [1, 2, 3, 4, 5].map(() => lines[0]) })] });
    expect(makePaper(l, { invoice: page, no: "1226", at: T(11) })).toMatchObject({ status: 409 });
    expect(makePaper(l, { quote: page, no: "Q1226", at: T(11) })).toMatchObject({ status: 409 });
    expect(makePaper(l, { from: "Q0101", date: "2026-12-20", no: "1226-2", at: T(11) })).toMatchObject({ status: 404 });
    expect(makePaper(l, { from: "Q1226", date: "2026-12-20", no: "1226-2", at: T(11) })).toMatchObject({ status: 400 });
  });

  it("a new price typed on the lead clears the yes, the same price does not", () => {
    const l = lead({ quote: 600, quoteYes: T(5) });
    expect(setPrice(l, 700, T(10)).quoteYes).toBeUndefined();
    expect(setPrice(l, 600, T(10)).quoteYes).toBe(T(5));
    expect(setPrice(l, null, T(10)).quote).toBeUndefined();
  });
});

describe("whether a paper may go", () => {
  const shot = (o: Partial<Invoice> = {}) => lead({ stage: "Shot", invoices: [bill(o)] });
  const now = (l: Lead, seen = shot()) => mayGo(l, "invoice", "1226", { lead: seen });

  it("goes as it is when nothing changed", () => {
    expect(now(shot())).toEqual({ go: bill() });
  });

  it.each([
    ["sent", shot({ sentAt: T(11) }), "Invoice 1226 is already sent. Nothing more went out.", true],
    ["paid by its payments", shot({ payments: [{ at: T(11), amount: 600, how: "Zelle", ref: "p" }] }), "Invoice 1226 is paid. Nothing was sent.", true],
    ["marked paid by hand", shot({ paidAt: T(11) }), "Invoice 1226 is paid. Nothing was sent.", true],
    ["with nothing left after the deposit", shot({ paid: 600 }), "Invoice 1226 is paid. Nothing was sent.", true],
    ["gone", lead({ stage: "Shot" }), "Invoice 1226 is no longer on this lead. Nothing was sent.", true],
    ["changed", shot({ payments: [{ at: T(11), amount: 200, how: "Zelle", ref: "p" }] }), "Invoice 1226 changed: it is $400 now. Nothing was sent. Check it, then send.", false],
  ])("one that is %s stays, and says why", (_, l, say, over) => {
    expect(now(l)).toEqual({ say, over });
  });

  it("one not made yet: made on another screen, or from numbers that moved, stays; else it is made", () => {
    const seen = { lead: lead({ stage: "Shot" }) };
    expect(mayGo(shot(), "invoice", undefined, seen)).toEqual({ say: "Invoice 1226 was made on another screen. Nothing was sent. Check it, then send.", over: false });
    expect(mayGo(shot({ sentAt: T(11) }), "invoice", undefined, seen)).toMatchObject({ over: true });
    expect(mayGo(seen.lead, "invoice", undefined, { ...seen, moved: true })).toEqual({ say: "The numbers on this lead changed. Nothing was sent. Check them, then send.", over: false });
    expect(mayGo(seen.lead, "invoice", undefined, seen)).toEqual({ go: null });
  });

  it("a mail of his from Gmail that named it sent it; a desk mail with no paper on it did not", () => {
    const named = (paper?: string) => lead({ quotes: [quote()], events: [{ at: T(11), kind: "replied", note: "Re: Quote Q1226", ...(paper === undefined ? {} : { paper }) }] });
    expect(mayGo(named(), "quote", "Q1226")).toMatchObject({ over: true });
    expect(mayGo(named(""), "quote", "Q1226")).toEqual({ go: quote() });
  });
});

describe("marking it sent", () => {
  const both = (o: Partial<Lead> = {}) => lead({ quotes: [quote(), quote({ no: "Q1226-2" })], invoices: [bill()], ...o });

  it("by number: that paper alone, the stage once, and nothing the second time", () => {
    const l = markSent(both(), { no: "Q1226-2" }, T(11), "s1");
    expect(l.quotes!.map((q) => q.sentAt)).toEqual([undefined, T(11)]);
    expect(l.invoices![0].sentAt).toBeUndefined();
    expect([l.stage, l.stageAt, notes(l, "stage")]).toEqual(["Quoted", T(11), ["Quoted"]]);
    expect(markSent(l, { no: "Q1226-2" }, T(12), "s2")).toBe(l);
  });

  it("an invoice logs its line and moves Shot to Invoiced", () => {
    const l = markSent(both({ stage: "Shot" }), { no: "1226" }, T(11), "s1");
    expect([l.stage, notes(l, "invoice")]).toEqual(["Invoiced", ["1226 sent"]]);
  });

  it("moves nothing from a step it does not answer, or on a lead that is over", () => {
    expect(markSent(both({ stage: "Confirmed" }), { no: "Q1226" }, T(11)).stage).toBe("Confirmed");
    expect(markSent(both({ outcome: "lost" }), { no: "Q1226" }, T(11))).toMatchObject({ stage: "Replied", quotes: [{ sentAt: T(11) }, {}] });
  });

  const desk = { event: { at: T(11), kind: "replied" as const, ref: "s1", note: "For Friday", paper: "1226" } };
  const sync = (mailed?: string) => ({ event: { at: T(11), kind: "replied" as const, ref: "s1", note: "For Friday" }, ...(mailed ? { mailed } : {}) });

  it("the desk's send, then the Gmail sync's copy: one mark, one line, one move", () => {
    const l = applyLeadEvent(both({ stage: "Shot" }), "ana@example.com", desk);
    expect([l.stage, l.invoices![0].sentAt, l.events.length]).toEqual(["Invoiced", T(11), 3]);
    expect(applyLeadEvent(l, l.email, sync("Invoice 1226 and quote Q1226"))).toBe(l);
  });

  it("the sync first, whatever it read: the desk's number still marks it, once", () => {
    const missed = applyLeadEvent(both({ stage: "Shot" }), "ana@example.com", sync());
    const l = applyLeadEvent(missed, missed.email, desk);
    expect([l.stage, l.invoices![0].sentAt, notes(l, "replied").length, notes(l, "invoice")]).toEqual(["Invoiced", T(11), 1, ["1226 sent"]]);
    const read = applyLeadEvent(both({ stage: "Shot" }), "ana@example.com", sync("Invoice 1226"));
    expect(applyLeadEvent(read, read.email, desk)).toBe(read);
  });

  it("a mail logged as carrying none, or another, is not made to carry one by a later answer", () => {
    for (const paper of ["", "1226-2"]) {
      const l = both({ stage: "Shot", events: [{ at: T(11), kind: "replied", ref: "s1", note: "Re: Invoice 1226", paper }] });
      expect(applyLeadEvent(l, l.email, { event: { at: T(12), kind: "replied", ref: "s1", paper: "1226" } })).toBe(l);
    }
  });
});

describe("the Gmail draft of a paper", () => {
  it("is found by its number, or by its words when it was made before drafts carried one", () => {
    const at = (e: Partial<LeadEvent>) => lead({ quotes: [quote()], events: [{ at: T(11), kind: "drafted", ref: "d1", ...e }] });
    expect(draftOf(at({ paper: "Q1226", note: "For Friday" }), quote())).toBe("d1");
    expect(draftOf(at({ note: "Quote Q1226, portraits" }), quote())).toBe("d1");
    expect(draftOf(at({ paper: "Q1226-2", note: "Quote Q1226" }), quote())).toBeUndefined();
    expect(draftOf(at({ paper: "", note: "Re: Quote Q1226" }), quote())).toBeUndefined();
    // The number came back after a paper was deleted: that draft was the old one's.
    expect(draftOf(at({ paper: "Q1226", at: T(9) }), quote())).toBeUndefined();
    expect(paperOnDraft(at({ paper: "Q1226" }), "d1")?.no).toBe("Q1226");
    expect(paperOnDraft(at({ paper: "Q1226", at: T(9) }), "d1")).toBeUndefined();
    expect(paperOnDraft(at({ note: "Re: Quote Q1226" }), "d1")).toBeUndefined();
  });
});
