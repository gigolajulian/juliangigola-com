import { describe, expect, it } from "vitest";
import { DEPOSIT as BY_SESSION } from "@/lib/leads/deposit-terms";
import {
  balance,
  cleanInvoice,
  shortDate,
  depositOfLead,
  dueOf,
  invoiceNo,
  MAX_INVOICE_ROWS,
  mmyy,
  namesInvoice,
  overdue,
  takenBy,
  usd,
  usdTrim,
  type InvoiceDetails,
} from "@/lib/leads/invoice";
import { DEPOSITS } from "@/tests/prices";

describe("invoice", () => {
  it("numbers by month: 1126, 1126-2, 1126-3", () => {
    expect(mmyy("2026-11-06")).toBe("1126");
    expect([0, 1, 2].map((n) => invoiceNo("2026-11-30", n))).toEqual(["1126", "1126-2", "1126-3"]);
  });
  it("takes the deposit off to the cent", () => {
    expect(
      balance({
        lines: [
          { desc: "a", qty: 1, rate: 450 },
          { desc: "b", qty: 3, rate: 0.1 },
        ],
        paid: 100,
      }),
    ).toBe(350.3);
  });
  it("takes a lead's deposit from what was paid, else their session, else the old $100", () => {
    expect(depositOfLead({ kind: "headshots", events: [{ kind: "payment", note: "Deposit", amount: 100 }] })).toBe(100);
    expect(depositOfLead({ kind: "headshots", events: [] })).toBe(BY_SESSION.headshots);
    expect(depositOfLead({ kind: "digitals" })).toBe(DEPOSITS.digitals);
    expect(depositOfLead({ kind: "session" })).toBe(100);
    // A returning client: the October $100 and today's $200. The link's intent wins, else the latest.
    const events = [
      { kind: "payment", ref: "pi_OLD", note: "Deposit", amount: 100 },
      { kind: "payment", ref: "pi_NEW", note: "Deposit", amount: 200 },
    ];
    expect(depositOfLead({ kind: "headshots", events })).toBe(200);
    expect(depositOfLead({ kind: "headshots", deposit: "https://dashboard.stripe.com/payments/pi_OLD", events })).toBe(100);
  });
  it("keeps the deposit an earlier payment or quote was made with, and gives a new one today's", () => {
    const q = { no: "Q1226", at: "2026-12-10T20:00:00Z", date: "2026-12-10", lines: [], paid: 0 };
    // paid before amounts were logged, and a quote from before it held its own
    expect(depositOfLead({ kind: "portraits", deposit: "https://dashboard.stripe.com/payments/pi_X" })).toBe(250);
    expect(depositOfLead({ kind: "graduation", quotes: [q] })).toBe(200);
    expect(depositOfLead({ kind: "portraits", quotes: [q, { ...q, deposit: 275 }] })).toBe(275);
    expect(depositOfLead({ kind: "portraits" })).toBe(DEPOSITS.portraits);
  });
  it("refuses empty lines, a bad date and a negative deposit", () => {
    expect(cleanInvoice({ date: "2026-11-06", lines: [] })).toHaveProperty("error");
    expect(cleanInvoice({ date: "11/6/2026", lines: [{ desc: "a", qty: 1, rate: 1 }] })).toHaveProperty("error");
    expect(cleanInvoice({ date: "2026-11-06", lines: [{ desc: "a", qty: 1, rate: 1 }], paid: -5 })).toHaveProperty("error");
    expect(cleanInvoice({ date: "2026-11-06", lines: [{ desc: " a ", qty: 1, rate: 1 }] })).toEqual({
      date: "2026-11-06",
      lines: [{ desc: "a", qty: 1, rate: 1 }],
      paid: 0,
    });
  });
  it("keeps a typed number, refuses one that is not a number", () => {
    const line = [{ desc: "a", qty: 1, rate: 1 }];
    expect(cleanInvoice({ no: "11262", date: "2026-11-09", lines: line })).toMatchObject({ no: "11262" });
    expect(cleanInvoice({ no: "1126-2", date: "2026-11-09", lines: line })).toMatchObject({ no: "1126-2" });
    expect(cleanInvoice({ no: "abc", date: "2026-11-09", lines: line })).toEqual({ error: "Bad invoice number." });
    expect(cleanInvoice({ date: "2026-11-09", lines: line })).not.toHaveProperty("no");
  });
  it("counts a typed number against the month only in the month's own format", () => {
    expect(["1126", "1126-2", "1126-3", "11262", "1026-2"].map((no) => takenBy(no, "2026-11-09"))).toEqual([1, 2, 3, 0, 0]);
    // The next made number after a typed "1126-2" is "1126-3", never "1126-2" again.
    expect(invoiceNo("2026-11-09", Math.max(1, takenBy("1126-2", "2026-11-09")))).toBe("1126-3");
  });
  describe("design B", () => {
    const b = {
      due: "2026-11-16",
      to: { name: "Sam Rivera", company: "", email: "" },
      project: "Test",
      caption: "Editorial",
      note: ["a", "b", "c"],
      depositNote: "",
      photo: `invoice-photo:${"0".repeat(32)}`,
      crop: { x: 2, y: -1, z: 9 },
      tone: "x",
    };
    const one = (n: number) => Array.from({ length: n }, (_, i) => ({ desc: `L${i}`, sub: ` s${i} `, qty: 1, rate: 100 }));
    it("keeps subs, clamps the framing, defaults the tone", () => {
      const got = cleanInvoice({ date: "2026-11-09", lines: one(1), paid: 0, b });
      expect(got).toMatchObject({ lines: [{ desc: "L0", sub: "s0" }], b: { crop: { x: 1, y: 0, z: 3 }, tone: "dark" } });
    });
    it("counts the deposit as a row, and needs a photo and a name", () => {
      expect(cleanInvoice({ date: "2026-11-09", lines: one(MAX_INVOICE_ROWS), paid: 0, b })).not.toHaveProperty("error");
      expect(cleanInvoice({ date: "2026-11-09", lines: one(MAX_INVOICE_ROWS), paid: 100, b })).toHaveProperty("error");
      expect(cleanInvoice({ date: "2026-11-09", lines: one(1), b: { ...b, photo: "invoice-photo:../x" } })).toHaveProperty("error");
      expect(cleanInvoice({ date: "2026-11-09", lines: one(1), b: { ...b, to: { name: " " } } })).toHaveProperty("error");
    });
    it("writes money and days as the page does", () => {
      expect([usdTrim(1500), usdTrim(1500.5), usdTrim(-100)]).toEqual(["$1,500", "$1,500.50", "-$100"]);
      expect([usd(1500), usd(-50)]).toEqual(["$1,500.00", "-$50.00"]);
      expect([shortDate("2026-11-09"), shortDate("2026-11-16", true)]).toEqual(["9 Nov", "16 Nov 2026"]);
    });
  });
});

describe("overdue", () => {
  // Made after PAID_BEFORE, so unpaid until something settles it.
  const inv = { date: "2026-11-12", at: "2026-11-12T20:00:00Z" };
  it("design B is due on its own date; one without B, 14 days after its date", () => {
    expect(dueOf({ ...inv, b: { due: "2026-11-19" } as InvoiceDetails })).toBe("2026-11-19");
    expect(dueOf(inv)).toBe("2026-11-26");
  });
  it("is unpaid and past due, never on the due day itself", () => {
    const b = { ...inv, b: { due: "2026-11-19" } as InvoiceDetails };
    expect([overdue(b, "2026-11-19"), overdue(b, "2026-11-20")]).toEqual([false, true]);
    expect(overdue({ ...b, paidAt: "2026-11-18T10:00:00Z" }, "2026-12-01")).toBe(false);
    // Made before the log: read as paid, so never overdue unless marked unpaid by hand.
    expect(overdue({ ...b, at: "2026-11-01T10:00:00Z" }, "2026-12-01")).toBe(false);
    expect(overdue({ ...b, at: "2026-11-01T10:00:00Z", unpaid: true }, "2026-12-01")).toBe(true);
  });
});

describe("namesInvoice", () => {
  it("finds the number in the subject or the PDF's name", () => {
    expect(namesInvoice("Invoice 1126, Portraits", "1126")).toBe(true);
    expect(namesInvoice("Re: shoot | INVOICE 1126-2 - TEST CLIENT.pdf", "1126-2")).toBe(true);
  });
  it("never inside a longer number, and only beside the word invoice", () => {
    expect(namesInvoice("Invoice 1126-2", "1126")).toBe(false);
    expect(namesInvoice("Invoice 11260", "1126")).toBe(false);
    expect(namesInvoice("Invoice 1126", "1126-2")).toBe(false);
    expect(namesInvoice("Parking at 1126 Main St", "1126")).toBe(false);
  });
});
