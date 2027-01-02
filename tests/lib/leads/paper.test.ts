import { describe, expect, it } from "vitest";
import { canCancel, cancelInvoice, depositOnQuote, draftOf, editPaper, makePaper, markSent, mayGo, mustTell, outdated, paperOnDraft, setPrice } from "@/lib/leads/paper";
import { depositOfLead, deskTotals, invoiceState, pageWords, quoteState, stateChip, type Invoice, type Quote } from "@/lib/leads/invoice";
import { docOf, docOffer } from "@/lib/leads/doc-send";
import { applyLeadEvent, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { depositWith, EXTRA_PRICE, extraName, offersOf } from "@/lib/booking/extras";
import { depositOfLines, QUOTE_EXTRAS, QUOTE_SESSIONS, quoteLines } from "@/lib/leads/quote-lines";
import { DEPOSITS, EXTRAS, half, PRICES, TEST_TOGETHER, TOGETHER, TRAVEL } from "@/tests/prices";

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

describe("the deposit on a quote", () => {
  const L = (desc: string, rate: number, qty = 1) => ({ desc, rate, qty });
  const portraits = L("Portraits", PRICES.portraits);
  const backdrop = L("Studio backdrop on location", EXTRAS.backdrop);
  const both = half(PRICES.portraits + EXTRAS.backdrop);
  const of = (ls: Invoice["lines"], o: Partial<Lead> = {}) => made(makePaper(lead({ kind: "portraits", ...o }), { quote: { ...page, lines: ls }, no: "Q1226", at: T(10) })).quotes!.at(-1)!.deposit;

  it("is what booking charges for the same session and extras, for every one the connector quotes", () => {
    const event = { portraits: "portraits", headshots: "headshots", graduation: "graduation", "model-test": "model-test", "studio-digitals": "digitals" } as const;
    for (const [session, slug] of Object.entries(event)) {
      const sold = QUOTE_EXTRAS.filter((x) => offersOf(slug).includes(x));
      for (const extras of [[], ...sold.map((x) => [x]), sold.slice(0, 2)]) {
        const ls = quoteLines({ session, extras });
        if ("error" in ls) throw new Error(ls.error);
        expect(depositOfLines(ls), `${session} ${extras}`).toBe(depositWith(slug, extras.join(",")));
      }
    }
    expect(depositOfLines(quoteLines({ session: "digitals-and-portraits" }) as Invoice["lines"])).toBe(TOGETHER / 2);
    expect(depositOfLines(quoteLines({ session: "digitals-and-model-test" }) as Invoice["lines"])).toBe(TEST_TOGETHER / 2);
    expect(QUOTE_SESSIONS).toHaveLength(Object.keys(event).length + 3);
  });

  it("reads the lines he types on the desk, by either name of an extra, whatever the lead's own session", () => {
    expect(of([portraits, backdrop])).toBe(both);
    expect(of([L(" portraits ", PRICES.portraits), L(extraName("portraits", "time"), EXTRAS.time)])).toBe(half(PRICES.portraits + EXTRAS.time));
    expect(of([portraits], { kind: "headshots" })).toBe(DEPOSITS.portraits);
  });

  it("reads a digitals visit typed as two lines, and never with both of its pairs", () => {
    const digitals = L("Studio digitals", TOGETHER - EXTRA_PRICE.editorial);
    const same = L(extraName("digitals", "editorial"), EXTRA_PRICE.editorial);
    expect(depositOfLines([digitals, same])).toBe(TOGETHER / 2);
    expect(depositOfLines([digitals, same, L(extraName("digitals", "modeltest"), EXTRA_PRICE.modeltest)])).toBeUndefined();
  });

  it("leaves travel and extra photos on the balance: booking takes neither", () => {
    expect(of([portraits, backdrop, L("Travel to Oakland", TRAVEL.near)])).toBe(both);
    expect(of([portraits, L("Extra retouched photos", 25, 5)])).toBe(DEPOSITS.portraits);
    // The desk's form saves each line as one amount.
    expect(of([portraits, backdrop, L("Extra retouched photos", 100)])).toBe(both);
  });

  it("leaves his own amounts as they were: the session's deposit, none set, or what was paid", () => {
    for (const ls of [[L("Portraits", 900)], [portraits, L("Studio backdrop on location", 90)], [portraits, L("Album", 200)], [portraits, backdrop, backdrop], [portraits, L("Headshots", PRICES.headshots)], [L("Wedding day", 4200)]])
      expect([depositOfLines(ls), of(ls)], ls.map((x) => x.desc).join()).toEqual([undefined, DEPOSITS.portraits]);
    const paid = { deposit: "https://dashboard.stripe.com/payments/pi_1", events: [{ at: T(2), kind: "payment" as const, note: "Deposit", amount: 250, ref: "pi_1" }] };
    expect(of([portraits, backdrop], paid)).toBe(250);
  });

  it("an unsent quote opened again keeps its deposit, and a changed line brings today's", () => {
    const old = quote({ lines: [portraits, backdrop], deposit: DEPOSITS.portraits });
    const l = lead({ kind: "portraits", quotes: [old] });
    const edit = (ls: Invoice["lines"], from = l) => made(editPaper(from, "Q1226", { ...page, lines: ls, date: "2026-12-11" }, T(12))).quotes![0];
    expect(edit([portraits, backdrop]).deposit).toBe(DEPOSITS.portraits);
    expect(depositOnQuote(l, [portraits, backdrop], old)).toBe(DEPOSITS.portraits);
    const more = [portraits, backdrop, L("Tethering", EXTRAS.tether)];
    expect(edit(more).deposit).toBe(half(PRICES.portraits + EXTRAS.backdrop + EXTRAS.tether));
    // what the form shows before the save is what the save keeps
    expect(depositOnQuote(l, more, old)).toBe(edit(more).deposit);
    // his own lines, with no deposit set, never get one from an edit
    expect(edit([portraits, backdrop], lead({ quotes: [quote({ lines: [L("Wedding day", 4200)], deposit: 0 })] })).deposit).toBe(0);
  });

  it("a sent quote keeps the deposit it went out with, on its page and when that deposit is paid", () => {
    const sent = quote({ lines: [portraits, backdrop], deposit: DEPOSITS.portraits, sentAt: T(11) });
    const l = lead({ kind: "portraits", quotes: [sent] });
    expect(editPaper(l, "Q1226", { ...page, lines: [portraits] }, T(12))).toMatchObject({ status: 409 });
    expect(depositOfLead(l)).toBe(DEPOSITS.portraits);
    expect(pageWords(sent, depositOfLead({ ...l, quotes: [sent] })).book![0]).toBe(`Deposit $${DEPOSITS.portraits} holds the date.`);
  });

  it("the invoice made from it takes off what was paid", () => {
    const l = made(makePaper(lead({ kind: "portraits" }), { quote: { ...page, lines: [portraits, backdrop] }, no: "Q1226", at: T(10) }));
    const booked = { ...l, deposit: "https://dashboard.stripe.com/payments/pi_1", events: [...l.events, { at: T(11), kind: "payment" as const, note: "Deposit", amount: both, ref: "pi_1" }] };
    const bill = made(makePaper(booked, { from: "Q1226", date: "2026-12-20", no: "1226", at: T(20) })).invoices![0];
    expect([bill.paid, pageWords(bill).amount]).toEqual([both, PRICES.portraits + EXTRAS.backdrop - both]);
  });
});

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

describe("a new quote replaces the older ones", () => {
  const next = (quotes: Quote[], ours?: (at: string) => boolean) => made(makePaper(lead({ quotes }), { quote: page, no: "Q1226-9", at: T(20), ours })).quotes!.map((q) => q.replacedBy);

  it("sent or not, but not one that became an invoice, and one replaced before keeps what replaced it", () => {
    expect(next([quote(), quote({ no: "Q1226-2", sentAt: T(11) }), quote({ no: "Q1226-3", invoicedAs: "1226" }), quote({ no: "Q1226-4", replacedBy: "Q1226-5" })])).toEqual(["Q1226-9", "Q1226-9", undefined, "Q1226-5", undefined]);
  });

  it("leaves an earlier shoot's quote alone", () => {
    expect(next([quote({ at: T(1) }), quote({ no: "Q1226-2" })], (at) => at >= T(5))).toEqual([undefined, "Q1226-9", undefined]);
  });

  it("a replaced one is not sent, not made an invoice, and not offered", () => {
    const l = lead({ quotes: [quote({ replacedBy: "Q1226-2", sentAt: T(11) }), quote({ no: "Q1226-2", b: { due: "2099-01-01" } as never })] });
    expect(quoteState(l.quotes![0])).toBe("Replaced");
    expect(mayGo(l, "quote", "Q1226")).toEqual({ over: true, say: "Quote Q1226 was replaced by Q1226-2. Nothing was sent." });
    expect(makePaper(l, { from: "Q1226", date: "2026-12-12", no: "1226", at: T(12) })).toMatchObject({ status: 409, error: "Quote Q1226 was replaced by Q1226-2." });
    expect(docOf(l, "quote", Date.parse(T(12))).made?.no).toBe("Q1226-2");
    expect(docOf({ ...l, quotes: [l.quotes![0]] }, "invoice", Date.parse(T(12))).from).toBeUndefined();
  });
});

describe("changing an unsent paper", () => {
  const cheaper = { ...page, lines: [{ desc: "Portraits", qty: 1, rate: 550 }] };

  it("keeps its number, its day, and the money on it", () => {
    const l = made(editPaper(lead({ invoices: [bill({ payments: [{ at: T(11), amount: 50, how: "Zelle", ref: "p" }] })] }), "1226", cheaper, T(12)));
    expect(l.invoices).toEqual([{ ...bill(), lines: cheaper.lines, payments: [expect.objectContaining({ amount: 50 })], editedAt: T(12) }]);
    expect(notes(l, "invoice")).toEqual(["1226 changed, $500.00 due"]);
  });

  it("a quote's new total is the lead's price and clears the yes; the same total clears nothing", () => {
    const l = lead({ quote: 600, quoteYes: T(11), quotes: [quote()] });
    expect(made(editPaper(l, "Q1226", cheaper, T(12)))).toMatchObject({ quote: 550, quoteYes: undefined, quotes: [{ no: "Q1226", at: T(10) }] });
    expect(made(editPaper(l, "Q1226", page, T(12))).quoteYes).toBe(T(11));
  });

  it.each<[string, Partial<Lead>, string]>([
    ["sent", { invoices: [bill({ sentAt: T(11) })] }, "1226"],
    ["sent before they were marked", { quotes: [quote()], events: [{ at: T(11), kind: "replied", note: "Quote Q1226" }] }, "Q1226"],
    ["paid", { invoices: [bill({ paidAt: T(11) })] }, "1226"],
    ["canceled", { invoices: [bill({ canceledAt: T(11) })] }, "1226"],
    ["replaced", { quotes: [quote({ replacedBy: "Q1226-2" })] }, "Q1226"],
    ["an invoice already", { quotes: [quote({ invoicedAs: "1226" })] }, "Q1226"],
  ])("not once it is %s", (_, o, no) => {
    expect(editPaper(lead(o), no, cheaper, T(12))).toMatchObject({ status: 409 });
  });

  it("not below what is paid on it, and not one that is not there", () => {
    const l = lead({ invoices: [bill({ payments: [{ at: T(11), amount: 580, how: "Zelle", ref: "p" }] })] });
    expect(editPaper(l, "1226", cheaper, T(12))).toMatchObject({ status: 400 });
    expect(editPaper(l, "1227", cheaper, T(12))).toMatchObject({ status: 404 });
  });

  it("a draft made before the change holds the old page", () => {
    const l = lead({ invoices: [bill({ editedAt: T(12) })], events: [{ at: T(11), kind: "drafted", ref: "d1", paper: "1226" }, { at: T(13), kind: "drafted", ref: "d2", paper: "1226" }] });
    expect([outdated(l, "d1", l.invoices![0]), outdated(l, "d2", l.invoices![0]), outdated(l, "d1", bill())]).toEqual([true, false, false]);
  });
});

describe("canceling an invoice", () => {
  const late = bill({ sentAt: T(11), b: { due: "2026-12-12" } as never });
  const l = lead({ stage: "Invoiced", invoices: [late] });
  const off = made(cancelInvoice(l, "1226", "cancel", T(20)));

  it("it counts nowhere, keeps its number and says so", () => {
    expect(deskTotals(l.invoices!, "2026-12-20")).toMatchObject({ left: 600, over: 600 });
    expect(deskTotals(off.invoices!, "2026-12-20")).toMatchObject({ left: 0, over: 0 });
    expect(stateChip(off.invoices![0], "2026-12-20", (x) => x.slice(5, 10))).toEqual({ s: "Canceled", label: "Canceled 12-20" });
    expect(mayGo(off, "invoice", "1226")).toMatchObject({ over: true, say: "Invoice 1226 is canceled. Nothing was sent." });
    expect(notes(off, "invoice")).toEqual(["1226 canceled"]);
  });

  it("restore brings back the very same invoice, told or not", () => {
    for (const x of [off, made(cancelInvoice(off, "1226", "told", T(21)))]) {
      const back = made(cancelInvoice(x, "1226", "restore", T(28)));
      expect(back.invoices).toEqual(l.invoices);
      expect([back.stage, invoiceState(back.invoices![0], "2026-12-20")]).toEqual(["Invoiced", "Overdue"]);
    }
  });

  it("asks to tell the client only when it went out, until he says they know", () => {
    expect(mustTell(off, off.invoices![0])).toBe(true);
    const told = made(cancelInvoice(off, "1226", "told", T(21)));
    expect(mustTell(told, told.invoices![0])).toBe(false);
    const quiet = made(cancelInvoice(lead({ invoices: [bill()] }), "1226", "cancel", T(20)));
    expect(mustTell(quiet, quiet.invoices![0])).toBe(false);
  });

  it("not with a payment on it or once paid; the booking deposit is no payment on it", () => {
    const paid = [bill({ payments: [{ at: T(11), amount: 50, how: "Zelle", ref: "p" }] }), bill({ paidAt: T(11) })];
    for (const i of paid) expect([canCancel(i), cancelInvoice(lead({ invoices: [i] }), "1226", "cancel", T(20))]).toMatchObject([false, { status: 409 }]);
    expect(canCancel(bill({ paid: 300 }))).toBe(true);
  });

  it("a second tap changes nothing", () => {
    expect(cancelInvoice(off, "1226", "cancel", T(22))).toBe(off);
    expect(cancelInvoice(l, "1226", "restore", T(22))).toBe(l);
  });

  it("a Stripe payment of its amount does not land on it, and the shoot can be invoiced again", () => {
    const paid = applyLeadEvent(off, off.email, { event: { at: T(22), kind: "payment", amount: 600, ref: "pi_1" }, settles: true, invoiceNo: "1226" });
    expect(paid.invoices).toEqual(off.invoices);
    expect([docOffer({ ...off, stage: "Shot" }), docOffer(off), docOffer(l)]).toEqual(["invoice", "invoice", null]);
  });
});
