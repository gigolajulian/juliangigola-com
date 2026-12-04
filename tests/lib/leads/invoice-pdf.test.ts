import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanFrom, pageWords, type Invoice } from "@/lib/leads/invoice";
import { fileName, invoicePdf, type InvoiceDoc } from "@/lib/leads/invoice-pdf";
import { COL, coverFit } from "@/lib/leads/invoice-photo";

/* The invoice PDF's name and bytes, and design B's photo placement. The
   faces it fetches come from public/ through a stubbed fetch. */

const inv: Invoice = { no: "1126", date: "2026-11-06", lines: [{ desc: "Portrait session", qty: 1, rate: 450 }], paid: 100, at: "" };
const doc = (over: Partial<InvoiceDoc> = {}): InvoiceDoc => ({
  from: cleanFrom({ name: "Julian Gigola", email: "hello@juliangigola.com" }),
  to: { name: "Kai / Lin: Co" },
  inv,
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

describe("fileName", () => {
  it("is the number and the client, without characters a file name cannot hold", () => {
    expect(fileName(doc())).toBe("INVOICE 1126 - Kai  Lin Co.pdf");
  });
  it("uses design B's company, upper case, falling back to the name", () => {
    const b = { to: { name: "Kai", company: "Acme", email: "" } } as Invoice["b"];
    expect(fileName(doc({ inv: { ...inv, b } }))).toBe("INVOICE 1126 - ACME.pdf");
    expect(fileName(doc({ inv: { ...inv, b: { ...b!, to: { name: "Kai", company: "", email: "" } } } }))).toBe("INVOICE 1126 - KAI.pdf");
  });
});

describe("invoicePdf", () => {
  // First: the faces are cached once loaded, and a failed load is not.
  it("fails clearly when a face cannot be fetched", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await expect(invoicePdf(doc())).rejects.toThrow(/Could not load/);
  });
  it("writes a one-page PDF named for the invoice, retrying the faces", async () => {
    vi.stubGlobal("fetch", async (url: string) => new Response(await readFile(join(process.cwd(), "public", url))));
    const file = await invoicePdf(doc());
    expect(file.name).toBe("INVOICE 1126 - Kai  Lin Co.pdf");
    expect(file.type).toBe("application/pdf");
    const text = new TextDecoder("latin1").decode(await file.arrayBuffer());
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Type /Pages /Count 1");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});

describe("coverFit", () => {
  it("covers the box, centred at 0.5", () => {
    const p = coverFit(2000, 1000, 100, 200, { x: 0.5, y: 0.5, z: 1 });
    expect(p).toEqual({ w: 400, h: 200, left: -150, top: -0 });
  });
  it("slides like object-position and zooms past cover", () => {
    expect(coverFit(2000, 1000, 100, 200, { x: 0, y: 0, z: 1 }).left).toBe(-0);
    expect(coverFit(2000, 1000, 100, 200, { x: 1, y: 0, z: 1 }).left).toBe(-300);
    const z = coverFit(1000, 1000, 100, 100, { x: 0.5, y: 0.5, z: 2 });
    expect([z.w, z.left, z.top]).toEqual([200, -50, -50]);
  });
  it("frames the column at 41% of A4", () => {
    expect(COL.w).toBeCloseTo(243.93, 2);
  });
});

describe("quotes and payments on the page", () => {
  const b = {
    due: "2026-12-17",
    to: { name: "Kai", company: "", email: "" },
    project: "",
    caption: "Portraits",
    note: ["", "", ""],
    depositNote: "Paid at booking",
    photo: `invoice-photo:${"0".repeat(32)}`,
    crop: { x: 0.5, y: 0.5, z: 1 },
    tone: "dark",
  } as Invoice["b"];
  const quote: Invoice = { ...inv, no: "Q1226", paid: 0, b };
  const paidIn = (n: number): Invoice => ({
    ...inv,
    b,
    payments: [{ at: "2026-12-04T12:00:00Z", amount: n, how: "Zelle", ref: "hand:1" }],
  });

  it("a quote is titled, named and worded as one, with what books the date where the bank sits", () => {
    expect(fileName(doc({ inv: quote }))).toBe("QUOTE Q1226 - KAI.pdf");
    expect(pageWords(quote, 150)).toMatchObject({
      title: "QUOTE",
      to: "Prepared for",
      taken: null,
      total: "Total",
      amount: 450,
      due: "Valid until ",
      book: ["Deposit $150 holds the date.", "Balance after the shoot."],
    });
  });
  it("an invoice's deposit and payments are one row, and what is left is the big number", () => {
    expect(pageWords({ ...inv, b })).toMatchObject({
      title: "INVOICE",
      taken: { t: "Deposit received", sub: "Paid at booking", n: -100 },
      amount: 350,
      book: null,
    });
    expect(pageWords(paidIn(200))).toMatchObject({ taken: { t: "Paid to date", n: -300 }, total: "Total due", amount: 150 });
    expect(pageWords(paidIn(350))).toMatchObject({ total: "Paid in full", amount: 0 });
  });
  it("draws a quote and a part-paid invoice as one page each", async () => {
    vi.stubGlobal("fetch", async (url: string) => new Response(await readFile(join(process.cwd(), "public", url))));
    const jpeg = new Uint8Array(await readFile(join(process.cwd(), "public", "work", "sian", "01.jpg")));
    for (const i of [quote, paidIn(200)]) {
      const file = await invoicePdf(doc({ inv: i, deposit: 150 }), { jpeg, w: 100, h: 100 });
      expect(new TextDecoder("latin1").decode(await file.arrayBuffer())).toContain("/Type /Pages /Count 1");
    }
  });
});
