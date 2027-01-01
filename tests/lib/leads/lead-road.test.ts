import { describe, expect, it } from "vitest";
import { docMail, docOffer, docToSend, fieldsOf, linesOf, mailName, movesTo } from "@/lib/leads/doc-send";
import { cleanFile } from "@/lib/leads/mail/build";
import { jobDays, monthOf, roadOf } from "@/lib/leads/lead-road";
import type { Lead } from "@/lib/leads/leads";

const at = "2026-12-01T20:00:00.000Z";
const now = Date.parse("2026-12-29T20:00:00Z");
const lead = (o: Partial<Lead> = {}): Lead => ({ email: "ana@example.com", name: "Ana Vale", kind: "Portraits", stage: "Replied", stageAt: at, firstAt: at, lastAt: at, unread: false, events: [], ...o }) as Lead;
const paper = (no: string, o = {}) => ({ no, at, date: "2026-12-04", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0, ...o });
const road = (o: Partial<Lead>) => roadOf(lead(o)).map((s) => `${s.name} ${s.state} ${s.note}`);

describe("the job's road", () => {
  it("puts a lead he answered on Quote, with nothing invented ahead", () => {
    expect(road({})).toEqual(["Inquiry done Dec 1", "Quote at Now", "Yes next Not yet", "Contract next Not yet", "Shoot next Not yet", "Invoice next Not yet", "Gallery next Not yet"]);
  });
  it("shows the shoot's day ahead of it, and moves past Contract once signed", () => {
    const o = { stage: "Confirmed" as const, shootOn: "2027-01-16", quoteYes: "2026-12-05T20:00:00Z", quotes: [paper("Q1226", { sentAt: "2026-12-04T20:00:00Z" })] };
    expect(road(o).slice(1, 5)).toEqual(["Quote done Dec 4", "Yes done Dec 5", "Contract at Now", "Shoot next Jan 16"]);
    expect(road({ ...o, contract: "Signed" }).slice(3, 5)).toEqual(["Contract done Signed", "Shoot at Jan 16"]);
  });
  it("says a shot job had no contract, and is all done once delivered", () => {
    expect(road({ stage: "Shot" }).slice(3, 6)).toEqual(["Contract done Not signed", "Shoot done Done", "Invoice at Now"]);
    expect(roadOf(lead({ stage: "Delivered" })).every((s) => s.state === "done")).toBe(true);
  });
  it("says a deposit link waits on Yes, sent once mailed, and dates Yes by the payment", () => {
    const ask = { id: "a1", at, amount: 300, for: "Deposit to hold Jan 8", covers: [], until: "2099-01-01" };
    const yes = (o: Partial<Lead>) => roadOf(lead(o), undefined, "2026-12-29")[2];
    expect(yes({ stage: "Quoted", asks: [ask] }).note).toBe("Deposit waiting");
    expect(yes({ stage: "Replied", asks: [{ ...ask, sentAt: at }] }).note).toBe("Deposit sent");
    expect(yes({ stage: "Quoted", asks: [{ ...ask, until: "2026-12-01" }] }).note).toBe("Now");
    const paid = roadOf(lead({ stage: "Confirmed", asks: [{ ...ask, paidAt: "2026-12-20T20:00:00Z" }] }), undefined, "2026-12-29");
    expect(paid.slice(2, 4).map((s) => `${s.name} ${s.state} ${s.note}`)).toEqual(["Yes done Dec 20", "Contract at Now"]);
    // Last year's link doesn't date this job.
    const old = roadOf(lead({ stage: "Confirmed", asks: [{ ...ask, paidAt: "2025-06-01T20:00:00Z" }] }), undefined, "2026-12-29");
    expect(old[2].note).toBe("Done");
  });
  it("shows the month with the next day in it", () => {
    const days = jobDays(lead({ stage: "Shot", shootOn: "2026-12-28", invoices: [paper("1226", { b: { due: "2027-01-05" } })] as never }));
    expect(days).toEqual([
      { day: "2026-12-28", kind: "shoot", what: "the shoot" },
      { day: "2027-01-05", kind: "due", what: "invoice 1226 due" },
    ]);
    expect([monthOf(days, "2026-12-29"), monthOf(days, "2027-02-01"), monthOf([], "2027-02-01")]).toEqual(["2027-01", "2027-01", null]);
  });
});

describe("the paper a lead waits for", () => {
  it("asks for the invoice after the shoot, whoever wrote last", () => {
    expect(docToSend(lead({ stage: "Shot", mail: { in: true, at } } as never), now)).toMatchObject({ kind: "invoice" });
    expect(docToSend(lead({ stage: "Call booked", when: at }), now)).toMatchObject({ kind: "quote" });
  });
  it("asks for nothing before the call, for a collab, with no address, or once one is out", () => {
    expect(docToSend(lead({ stage: "Call booked", when: "2027-01-05T20:00:00Z" }), now)).toBeNull();
    expect(docToSend(lead({ stage: "Shot", deal: "collab" } as never), now)).toBeNull();
    expect(docToSend(lead({ stage: "Shot", email: "ig:ana" }), now)).toBeNull();
    expect(docToSend(lead({ stage: "Shot", invoices: [paper("1226", { sentAt: at })] }), now)).toBeNull();
  });
  it("takes the one already made, or the quote it comes from", () => {
    expect(docToSend(lead({ stage: "Shot", invoices: [paper("1226", { b: { due: "2027-01-05" } })] } as never), now)?.made?.no).toBe("1226");
    expect(docToSend(lead({ stage: "Shot", quotes: [paper("Q1226", { sentAt: at })] }), now)?.from?.no).toBe("Q1226");
  });
  it("never sends one again that a mail of his named, nor one past its day", () => {
    const named = { quotes: [paper("Q1226", { b: { due: "2027-01-05" } })], events: [{ at, kind: "replied", note: "Quote Q1226, portraits" }] };
    expect(docToSend(lead({ stage: "Call booked", when: at, ...named } as never), now)).toBeNull();
    expect(docToSend(lead({ stage: "Call booked", when: at, quotes: [paper("Q1226", { b: { due: "2026-12-11" } })] } as never), now)).toEqual({ kind: "quote", made: undefined });
    // An old open invoice: no second one beside it.
    const old = lead({ stage: "Shot", invoices: [paper("1226", { b: { due: "2026-12-11" } })] } as never);
    expect([docToSend(old, now), docOffer(old)]).toEqual([null, null]);
    expect(docOffer(lead({ stage: "Shot", invoices: [paper("1226", { paidAt: at })] }))).toBe("invoice");
  });
  it("a new total reaches the one line of a quote, and never flattens a quote with more", () => {
    const one = { kind: "invoice" as const, from: paper("Q1226") };
    const l = lead({ stage: "Shot" });
    expect(linesOf(l, one, { ...fieldsOf(l, one), amount: "650" })).toMatchObject([{ desc: "Portraits", rate: 650 }]);
    const two = { kind: "invoice" as const, from: paper("Q1226", { lines: [{ desc: "A", qty: 1, rate: 400 }, { desc: "B", qty: 1, rate: 200 }] }) };
    expect(linesOf(l, two, fieldsOf(l, two))).toHaveLength(2);
  });
  it("moves the lead only from the steps it answers", () => {
    expect([movesTo("quote", "Replied"), movesTo("quote", "Confirmed"), movesTo("invoice", "Shot"), movesTo("invoice", "Confirmed")]).toEqual(["Quoted", null, "Invoiced", null]);
  });
  it("writes only what is on the paper", () => {
    expect(docMail("invoice", "Ana", paper("1226", { paid: 200, b: { due: "2027-01-05" } }) as never)).toBe(
      "Hi Ana,\n\nYour invoice is attached: $600, with $200 paid. That leaves $400, due Jan 5.\n\nThank you,\nJulian",
    );
  });
  it("names the file as the mail route takes it, accents and all", () => {
    for (const n of ["QUOTE Q1226 - JOSÉ & ŁUKASZ.pdf", "INVOICE 1226-2 - 山田.pdf"]) expect(cleanFile({ name: mailName(n), data: "JVBERi0x" })).not.toBeNull();
    expect(mailName("QUOTE Q1226 - JOSÉ.pdf")).toBe("QUOTE Q1226 - JOSE.pdf");
  });
});
