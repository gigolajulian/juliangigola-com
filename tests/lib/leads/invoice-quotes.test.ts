import { beforeEach, describe, expect, it } from "vitest";
// Relative imports: the coverage scanner resolves `@/` under src/, which this repo does not have.
import { patchLead } from "../../../lib/leads/lead-patch";
import { sealer } from "@/lib/seal";
import { readLead, writeLead } from "../../../lib/leads/lead-store";
import { applyLeadEvent, leadSummary, type Lead } from "../../../lib/leads/leads";
import { merge } from "../../../lib/leads/lead-crm";
import { paidTotal } from "../../../lib/leads/activity-log";
import {
  balance,
  deskTotals,
  invoiceState,
  isSettled,
  namesInvoice,
  namesQuote,
  overdue,
  paidOn,
  quoteNo,
  quoteState,
  stateChip,
  type Invoice,
} from "../../../lib/leads/invoice";
import { depositOfLead } from "@/lib/leads/invoice";
import { DEPOSITS } from "@/tests/prices";
import { FakeKV, LEADS_KEY } from "../../backend/fakes";

/* Quotes, payments on an invoice, and the state each one shows (Julian, 2026-12-04: "build our own into leads so it's
   easier for me to make invoices and stuff like that and track them"). Fake people only. */

const s = (await sealer(LEADS_KEY))!;
const EMAIL = "maya@example.com";
const B = {
  due: "2026-12-17",
  to: { name: "Maya Ortiz", company: "", email: EMAIL },
  project: "",
  caption: "Portraits · 12 Dec",
  note: ["a", "b", "c"],
  depositNote: "",
  photo: `invoice-photo:${"0".repeat(32)}`,
  crop: { x: 0.5, y: 0.5, z: 1 },
  tone: "dark",
};
const QUOTE = { date: "2026-12-03", lines: [{ desc: "Portraits", sub: "2 hours", qty: 1, rate: 650 }], b: B };
const BILL = { date: "2026-12-12", lines: [{ desc: "Portraits", qty: 1, rate: 650 }], paid: 150 };
let kv: FakeKV;
let id: string;

const seed = async (extra: Partial<Lead> = {}) => {
  const lead = applyLeadEvent(null, EMAIL, { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry", ref: "msg:1" }, name: "Maya Ortiz" });
  await writeLead(kv as never, s, id, { ...lead, ...extra });
  kv.puts = [];
};
beforeEach(async () => {
  kv = new FakeKV();
  id = await s.id(EMAIL);
  await seed();
});
const patch = async (body: Record<string, unknown>) => {
  const r = await patchLead(kv as never, s, { id, ...body });
  return "error" in r ? { status: r.status, error: r.error } : { status: 200, lead: r.lead };
};
const stored = async () => (await readLead(kv as never, s, id))!;
const inv = (over: Partial<Invoice> = {}): Invoice => ({
  no: "1226",
  date: "2026-12-12",
  at: "2026-12-12T20:00:00Z",
  lines: [{ desc: "Portraits", qty: 1, rate: 650 }],
  paid: 150,
  b: { ...B, due: "2026-12-26" } as Invoice["b"],
  ...over,
});

it("a new quote holds the deposit it was made with, an old one on the lead or not", async () => {
  await seed({ kind: "portraits", quotes: [inv({ no: "Q1126", paid: 0 })] });
  await patch({ quoteDoc: QUOTE });
  expect((await stored()).quotes!.map((q) => q.deposit)).toEqual([undefined, DEPOSITS.portraits]);
});

it("a deposit link he pastes stands for the deposit of that day", async () => {
  await seed({ kind: "portraits" });
  expect((await patch({ deposit: "https://dashboard.stripe.com/payments/pi_BYHAND123" })).status).toBe(200);
  expect(depositOfLead(await stored())).toBe(DEPOSITS.portraits);
});

describe("numbers", () => {
  it("quotes count in their own series, apart from invoices", async () => {
    expect([quoteNo("2026-12-03", 0), quoteNo("2026-12-03", 1)]).toEqual(["Q1226", "Q1226-2"]);
    await patch({ invoice: BILL });
    const a = await patch({ quoteDoc: QUOTE });
    const b = await patch({ quoteDoc: QUOTE });
    expect([a.lead?.quotes?.[0].no, b.lead?.quotes?.[1].no]).toEqual(["Q1226", "Q1226-2"]);
    expect(kv.data.get("quotes:1226")?.value).toBe("2");
    expect(kv.data.get("invoices:1226")?.value).toBe("1");
    // A quote is never money owed: nothing reads it as an invoice.
    expect((await stored()).invoices).toHaveLength(1);
  });

  it("a new quote is the lead's price, from a sheet that sends no price of its own, and the yes to the old one goes", async () => {
    await seed({ quote: 400, quoteYes: "2026-12-02T20:00:00Z" });
    const r = await patch({ quoteDoc: QUOTE });
    expect(r.lead).toMatchObject({ quote: 650 });
    expect(r.lead).not.toHaveProperty("quoteYes");
    // A price sent beside the quote stands, and an invoice leaves it be.
    expect((await patch({ quoteDoc: QUOTE, quote: 700 })).lead?.quote).toBe(700);
    expect((await patch({ invoice: BILL })).lead?.quote).toBe(700);
  });

  it("refuses a quote without its page, and a typed number or deposit is dropped", async () => {
    expect(await patch({ quoteDoc: { ...QUOTE, b: undefined } })).toMatchObject({ status: 400 });
    const r = await patch({ quoteDoc: { ...QUOTE, no: "9999", paid: 100 } });
    expect(r.lead?.quotes?.[0]).toMatchObject({ no: "Q1226", paid: 0 });
  });
});

describe("a quote becomes an invoice", () => {
  it("takes the next invoice number, today's date, due in 7 days, the deposit off, and marks the quote", async () => {
    await seed({ deposit: "https://dashboard.stripe.com/payments/pi_12345678", kind: "portraits" });
    await patch({ quoteDoc: QUOTE });
    const r = await patch({ quoteToInvoice: "Q1226" });
    expect(r.status).toBe(200);
    const made = r.lead!.invoices![0];
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    expect(made.date).toBe(today);
    expect(Date.parse(made.b!.due) - Date.parse(today)).toBe(7 * 864e5);
    expect(made.no).toBe(`${today.slice(5, 7)}${today.slice(2, 4)}`);
    expect(made.paid).toBeGreaterThan(0);
    expect(made.lines).toEqual(r.lead!.quotes![0].lines);
    expect(r.lead!.quotes![0].invoicedAs).toBe(made.no);
    expect(quoteState(r.lead!.quotes![0])).toBe("Invoiced");
  });

  it("refuses a second tap, an unknown quote, and one patch making two invoices", async () => {
    await patch({ quoteDoc: QUOTE });
    await patch({ quoteToInvoice: "Q1226" });
    kv.puts = [];
    expect(await patch({ quoteToInvoice: "Q1226" })).toMatchObject({ status: 409 });
    expect(await patch({ quoteToInvoice: "Q0101" })).toMatchObject({ status: 404 });
    expect(await patch({ quoteToInvoice: "Q1226", invoice: BILL })).toMatchObject({ status: 400 });
    expect(kv.puts).toEqual([]);
  });
});

describe("payments on an invoice", () => {
  it("a hand payment is a row and one payment line; undo takes both off", async () => {
    await patch({ invoice: BILL });
    const r = await patch({ payment: { amount: 200, date: "2026-12-04", method: "Zelle", invoice: "1226" } });
    const v = r.lead!.invoices![0];
    expect(v.payments).toEqual([expect.objectContaining({ amount: 200, how: "Zelle" })]);
    expect(balance(v)).toBe(300);
    expect(invoiceState(v, "2026-12-05")).toBe("Partly paid");
    expect(r.lead!.events.filter((e) => e.kind === "payment").map((e) => e.amount)).toEqual([200]);
    await patch({ payment: { undo: v.payments![0].ref } });
    const l = await stored();
    expect(l.invoices![0].payments).toBeUndefined();
    expect(paidTotal(l.events)).toBe(0);
  });

  it("refuses a payment against an invoice that is not there, writing nothing", async () => {
    expect(await patch({ payment: { amount: 5, date: "2026-12-04", method: "Cash", invoice: "0101" } })).toMatchObject({ status: 404 });
    expect(await patch({ payment: { amount: 5, date: "2026-12-04", method: "Cash", invoice: "x" } })).toMatchObject({ status: 400 });
    expect(kv.puts).toEqual([]);
  });

  it("deposit, Zelle and a part Stripe payment: paid once the rows reach the total, and paid total counts it once", async () => {
    await seed({ events: [{ at: "2026-12-02T10:00:00Z", kind: "payment", ref: "pi_dep", note: "Deposit", amount: 150 }] });
    await patch({ invoice: BILL });
    await patch({ payment: { amount: 200, date: "2026-12-04", method: "Zelle", invoice: "1226" } });
    let l = await stored();
    const stripe = (ref: string, amount: number, no?: string) =>
      applyLeadEvent(l, EMAIL, { event: { at: "2026-12-06T10:00:00Z", kind: "payment", ref, amount }, settles: true, invoiceNo: no });
    l = stripe("pi_1", 300, "1226");
    expect(isSettled(l.invoices![0])).toBe(true);
    expect(paidOn(l.invoices![0])).toBe("2026-12-06T10:00:00Z");
    expect(invoiceState(l.invoices![0], "2027-01-30")).toBe("Paid");
    // A webhook retry adds no second row.
    expect(
      applyLeadEvent(l, EMAIL, { event: { at: "2026-12-06T10:00:00Z", kind: "payment", ref: "pi_1", amount: 300 }, settles: true }),
    ).toBe(l);
    expect(paidTotal(l.events)).toBe(650);
  });

  it("a Stripe payment naming the invoice for part of it leaves it Partly paid; an unnamed one matches only the exact balance", async () => {
    await patch({ invoice: BILL });
    let l = await stored();
    l = applyLeadEvent(l, EMAIL, { event: { at: "2026-12-06T10:00:00Z", kind: "payment", ref: "pi_a", amount: 100 }, settles: true });
    expect(l.invoices![0].payments).toBeUndefined();
    l = applyLeadEvent(l, EMAIL, {
      event: { at: "2026-12-06T11:00:00Z", kind: "payment", ref: "pi_b", amount: 100 },
      settles: true,
      invoiceNo: "1226",
    });
    expect(invoiceState(l.invoices![0], "2026-12-07")).toBe("Partly paid");
    l = applyLeadEvent(l, EMAIL, { event: { at: "2026-12-07T10:00:00Z", kind: "payment", ref: "pi_c", amount: 400 }, settles: true });
    expect(isSettled(l.invoices![0])).toBe(true);
  });
});

describe("state", () => {
  it("Paid beats Overdue beats Partly paid beats Sent beats Draft", () => {
    const part = { payments: [{ at: "2026-12-14T10:00:00Z", amount: 200, how: "Zelle", ref: "hand:1" }] };
    expect(invoiceState(inv(), "2026-12-13")).toBe("Draft");
    expect(invoiceState(inv({ sentAt: "2026-12-12T21:00:00Z" }), "2026-12-13")).toBe("Sent");
    expect(invoiceState(inv(part), "2026-12-15")).toBe("Partly paid");
    expect(invoiceState(inv(part), "2026-12-27")).toBe("Overdue");
    expect(invoiceState(inv({ paidAt: "2026-12-20T10:00:00Z" }), "2026-12-27")).toBe("Paid");
    expect([quoteState({ ...inv(), no: "Q1226" }), quoteState({ ...inv(), no: "Q1226", sentAt: "x" })]).toEqual(["Draft", "Sent"]);
  });

  it("an invoice from before reads as it did: no payments field, before the log, marked unpaid", () => {
    const old = inv({ at: "2026-11-01T10:00:00Z", b: undefined, date: "2026-11-01" });
    expect([balance(old), isSettled(old), overdue(old, "2026-12-30")]).toEqual([500, true, false]);
    expect([isSettled({ ...old, unpaid: true }), overdue({ ...old, unpaid: true }, "2026-12-30")]).toEqual([false, true]);
    expect([balance(inv()), isSettled(inv()), paidOn(inv())]).toEqual([500, false, undefined]);
  });
});

describe("sent detection", () => {
  it("a quote is Sent when a mail names it; a quote's number never sends invoice 1226", () => {
    expect(namesQuote("Quote Q1226 for your portraits", "Q1226")).toBe(true);
    expect(namesQuote("QUOTE Q1226-2 - MAYA.pdf", "Q1226")).toBe(false);
    expect(namesInvoice("Your invoice and quote Q1226", "1226")).toBe(false);
    expect(namesInvoice("Invoice 1226", "1226")).toBe(true);
  });

  it("a mail naming the quote marks it on the lead", async () => {
    await patch({ quoteDoc: QUOTE });
    const l = applyLeadEvent(await stored(), EMAIL, {
      event: { at: "2026-12-03T12:00:00Z", kind: "replied", ref: "g:1" },
      mailed: "Quote Q1226 | QUOTE Q1226 - MAYA.pdf",
    });
    expect(l.quotes![0].sentAt).toBe("2026-12-03T12:00:00Z");
  });
});

describe("merge", () => {
  it("keeps both records' quotes", () => {
    const a = applyLeadEvent(null, EMAIL, { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } });
    const q = { ...inv(), no: "Q1226" };
    const out = merge(
      { ...a, quotes: [q] },
      { ...a, email: "other@example.com", quotes: [{ ...q, no: "Q1226-2", at: "2026-12-13T10:00:00Z" }] },
      "2026-12-14T10:00:00Z",
    );
    expect(out.quotes?.map((x) => x.no)).toEqual(["Q1226", "Q1226-2"]);
  });
});

describe("the desk's chips and tiles", () => {
  const day = (iso: string) => iso.slice(5, 10);
  const base: Invoice = { no: "1226", date: "2026-12-01", at: "2026-12-01T20:00:00Z", lines: [{ desc: "Portraits", qty: 1, rate: 650 }], paid: 150, b: { due: "2026-12-15" } as Invoice["b"] };
  const row = (amount: number, at: string) => ({ at, amount, how: "Zelle", ref: `hand:${at}` });

  it("says the state with its day, and how late an overdue one is", () => {
    expect(stateChip(base, "2026-12-04", day)).toEqual({ s: "Draft", label: "Draft" });
    expect(stateChip({ ...base, sentAt: "2026-12-02T18:00:00Z" }, "2026-12-04", day).label).toBe("Sent 12-02");
    expect(stateChip(base, "2026-12-18", day)).toEqual({ s: "Overdue", label: "Overdue 3 days" });
    expect(stateChip(base, "2026-12-16", day).label).toBe("Overdue 1 day");
    expect(stateChip({ ...base, payments: [row(500, "2026-12-14T19:00:00Z")] }, "2026-12-20", day).label).toBe("Paid 12-14");
    expect(stateChip({ ...base, no: "Q1226", paid: 0, invoicedAs: "1226" } as Invoice, "2026-12-20", day).s).toBe("Invoiced");
  });

  it("left to pay and overdue count open invoices; paid this month counts rows and the rest of one marked paid", () => {
    const open = { ...base, no: "1226-2", payments: [row(200, "2026-12-03T19:00:00Z")] }; // 300 left, due 12-15
    const late = { ...base, no: "1126", date: "2026-11-01", b: { due: "2026-11-20" } as Invoice["b"] }; // 500 left, overdue
    const marked = { ...base, no: "1226-3", paidAt: "2026-12-02T19:00:00Z" }; // 500 settled by hand
    const lastMonth = { ...base, no: "1126-2", payments: [row(500, "2026-11-30T19:00:00Z")] }; // paid in November
    expect(deskTotals([open, late, marked, lastMonth], "2026-12-04")).toEqual({ left: 800, over: 500, paid: 700 });
  });

  it("reads the month in Pacific time: 4pm on Nov 30 there is already Dec 1 in UTC", () => {
    const late = { ...base, payments: [row(500, "2026-12-01T00:30:00Z")] };
    expect(deskTotals([late], "2026-12-04").paid).toBe(0);
  });
});

describe("the list row", () => {
  // KV metadata holds 1024 bytes: a quote in the summary made every quote save a 413 (QA, 2026-12-04). The fake KV has no limit.
  it("leaves quotes out of the summary, as invoices, so a lead with many still fits the metadata", async () => {
    const q = { no: "Q1226", date: "2026-12-02", at: "2026-12-02T20:00:00Z", lines: [{ desc: "Portraits ".repeat(4), qty: 1, rate: 650 }], paid: 0, b: B };
    const l = { email: EMAIL, name: "Maya Ortiz", stage: "Inquiry", firstAt: q.at, lastAt: q.at, stageAt: q.at, events: [], quotes: Array.from({ length: 6 }, (_, i) => ({ ...q, no: `Q1226-${i + 2}` })) } as unknown as Lead;
    const row = leadSummary(l);
    expect(row).not.toHaveProperty("quotes");
    expect(JSON.stringify({ s: await s.seal(row) }).length).toBeLessThanOrEqual(1000);
  });
});
