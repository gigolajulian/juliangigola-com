import { depositFor, depositWas } from "@/lib/leads/deposit-terms";
import type { InboxKV as KV } from "@/lib/kv";
import { asRecord } from "@/lib/json";
import { DAY_MS, TZ } from "@/lib/time-zone";

/* ── invoices from a lead ─────────────────────────────────────────
 * An invoice from the lead, in the
 * template of his JG INVOICE GENERATOR, numbered MMYY, a second one in the
 * same month 1126-2. It never sends: the desk makes the PDF and hands it
 * to Share or a Gmail draft. Pure functions here; `/api/leads` stores the
 * invoice on the lead (sealed) and `lib/leads/invoice-pdf.ts` draws it.
 * ─────────────────────────────────────────────────────────────── */

/** `sub` is design B's short line under a title: what was done. */
export type InvoiceLine = { desc: string; qty: number; rate: number; sub?: string };
/** Where the photo sits in B's photo column: x and y from 0 to 1 as CSS object-position, z the zoom over cover (1 to 3). */
export type Crop = { x: number; y: number; z: number };
/**
 * Design B, the dark page with a photo, is the default template.
 * Everything on that page that is not in the lines.
 * `photo` is the KV key of the sealed photo; `tone` is the wordmark's shade
 * over it, read from the pixels under it when the invoice was made.
 */
export type InvoiceDetails = {
  due: string;
  to: { name: string; company: string; email: string };
  project: string;
  caption: string;
  note: [string, string, string];
  depositNote: string;
  photo: string;
  crop: Crop;
  tone: "dark" | "light";
};
/** One invoice as it was made. `date` is the day on it, YYYY-MM-DD. `paid` is the deposit taken off. `b` marks a design B invoice. */
/** `paidAt`: when it was settled, by a matching Stripe payment or by hand. `unpaid`: marked unpaid by hand, for one made before PAID_BEFORE. */
/** `sentAt`: when hello@ mailed it to the client, seen by the Gmail sync (`lib/leads/sync/gmail-sync.ts`). */
export type Invoice = {
  no: string;
  date: string;
  lines: InvoiceLine[];
  paid: number;
  notes?: string;
  at: string;
  b?: InvoiceDetails;
  paidAt?: string;
  unpaid?: boolean;
  sentAt?: string;
  /** When its page was last changed by hand. A paper that is sent is never changed. */
  editedAt?: string;
  /** An invoice he canceled: it counts nowhere and can be restored. `toldAt`: the client knows, by his word. */
  canceledAt?: string;
  toldAt?: string;
  /** Money taken against it after it was made: a Stripe payment matched to it, or one he logged (Zelle, cash). `ref` is the
   *  payment event's, so a webhook retry adds nothing and an undo finds its row. */
  payments?: InvoicePayment[];
};
export type InvoicePayment = { at: string; amount: number; how: string; ref: string };
/** A quote (`lead.quotes`): the same page titled QUOTE, numbered Q1226 in its own series; `b.due` is the day it is valid until.
 *  Kept apart from `lead.invoices`, so nothing that counts money owed ever counts a quote. `invoicedAs`: the invoice it became. */
/** `replacedBy`: the newer quote of the same job; this one is only for reading. */
/** `deposit`: what books the date, as the quote said when it was made. None on one from before 2026-12-30 (`depositWas`). */
export type Quote = Invoice & { invoicedAs?: string; replacedBy?: string; deposit?: number };
/** Invoices made before the activity log count as paid: read here, no record rewritten. */
export const PAID_BEFORE = "2026-11-12";
type Settles = Pick<Invoice, "paidAt" | "unpaid" | "at" | "payments" | "canceledAt"> & Partial<Pick<Invoice, "lines" | "paid">>;
/** Its payments bring it to nothing left. */
const paidDown = (i: Settles) => !!i.payments?.length && balance({ lines: i.lines ?? [], paid: i.paid ?? 0, payments: i.payments }) <= 0;
/** Paid: marked by hand, paid down to nothing by its payments, or made before the activity log. */
export const isSettled = (i: Settles) => !!i.paidAt || paidDown(i) || (!i.unpaid && i.at < PAID_BEFORE);
/** Counts as billed: everything but a canceled one. */
export const isBilled = (i: Pick<Invoice, "canceledAt">) => !i.canceledAt;
/** Still owed: billed, and not paid. */
export const isOpen = (i: Settles) => isBilled(i) && !isSettled(i);
/** When it was paid: his mark, else the payment that cleared it. */
export const paidOn = (i: Settles) => i.paidAt ?? (paidDown(i) ? i.payments!.at(-1)!.at : undefined);
/** Design B carries its due date; an invoice from before design B is due 14 days after its date. */
export const dueOf = (i: Pick<Invoice, "date" | "b">) =>
  i.b?.due ?? new Date(Date.parse(`${i.date}T12:00:00Z`) + 14 * DAY_MS).toISOString().slice(0, 10);
/** Unpaid and past its due date on `today` (YYYY-MM-DD, Pacific). */
export const overdue = (i: Settles & Pick<Invoice, "date" | "b">, today: string) => isOpen(i) && dueOf(i) < today;
export type DocState = "Draft" | "Sent" | "Partly paid" | "Paid" | "Overdue" | "Invoiced" | "Replaced" | "Canceled";
/** An invoice's state, worked out each time, never stored: Canceled beats Paid beats Overdue beats Partly paid beats Sent. Draft is made, not mailed yet. */
export function invoiceState(i: Invoice, today: string): DocState {
  if (i.canceledAt) return "Canceled";
  if (isSettled(i)) return "Paid";
  if (overdue(i, today)) return "Overdue";
  if (paidIn(i) > 0) return "Partly paid";
  return i.sentAt ? "Sent" : "Draft";
}
export const quoteState = (q: Quote): DocState => (q.invoicedAs ? "Invoiced" : q.replacedBy ? "Replaced" : q.sentAt ? "Sent" : "Draft");
/** A sent mail's subject or attachment names (`text`) name invoice `no`: "Invoice 1126", "INVOICE 1126-2 - CLIENT.pdf". Never 1126 inside 1126-2 or 11260, and only beside the word invoice, so "1126 Main St" is not one. */
export const namesInvoice = (text: string, no: string) =>
  /invoice/i.test(text) && /^[\d-]+$/.test(no) && new RegExp(`(?<![\\dA-Za-z-])${no}(?!\\d|-\\d)`).test(text);
/** The same for a quote: "Quote Q1226", "QUOTE Q1226-2 - CLIENT.pdf". */
export const namesQuote = (text: string, no: string) =>
  /quote/i.test(text) && /^Q[\d-]+$/.test(no) && new RegExp(`(?<![\\dA-Za-z-])${no}(?!\\d|-\\d)`, "i").test(text);
/** His own details on every invoice. Kept sealed in KV, never in the code: the repo is public. Bank and tax lines are design B's. */
export type InvoiceFrom = {
  name: string;
  a1: string;
  a2: string;
  a3: string;
  email: string;
  phone: string;
  ein: string;
  signoff: string;
  notes: string;
  bank: string;
  routing: string;
  account: string;
  late: string;
  tax: string;
};

/** A lead's deposit in dollars: what the site logged as paid (`tell` in lib/booking/deposit.ts), else what stood when it was taken or quoted, else
    their session's now (`lib/leads/deposit-terms.ts`). A new quote passes no `quotes`; an old one's page, its own alone. */
type Paying = {
  kind?: string;
  deposit?: string;
  job?: { at: string; was?: string };
  events?: { at?: string; kind: string; ref?: string; note?: string; amount?: number; deposit?: number }[];
  quotes?: Quote[];
  asks?: { at?: string; paidAt?: string; ref?: string; refs?: string[]; amount: number; got?: number; refunded?: number }[];
};
/** Stripe refs of deposits paid by link (`lib/leads/deposit-ask.ts`): payments of their own, never the session's deposit. */
const askRefs = (l: Paying) => new Set((l.asks ?? []).flatMap((a) => a.refs ?? (a.ref ? [a.ref] : [])));
/** Whether what happened at `at` is of the same job as a paper made at `of`. No `of`, or none yet: the job at hand (`Lead.job`). */
export const sameJob = (l: Pick<Paying, "job">, at?: string, of?: string) => {
  const earlier = (x?: string) => !!x && !!l.job && Date.parse(x) < Date.parse(l.job.at);
  return earlier(at) === earlier(of);
};
/** What the deposit links made for one job paid, less what was refunded, from the asks themselves (the lead's log keeps only its last events). */
export function askPaidTotal(l: Paying, of?: string): number {
  const n = (l.asks ?? []).filter((a) => a.paidAt && sameJob(l, a.at, of)).reduce((n, a) => n + Math.max(0, (a.got ?? a.amount) - (a.refunded ?? 0)), 0);
  return Math.round(n * 100) / 100;
}
/** The Stripe link of the session's deposit paid on that job. */
const depositLink = (l: Paying, of?: string) => (sameJob(l, of) ? l.deposit : l.job?.was);
/** Paid before the invoice, on one job: the session's deposit, when it was paid, and every deposit link paid. `of`: when the paper it is
    for was made, so an earlier job's keeps that job's money; the job at hand without it. */
export const paidUpFront = (l: Paying, of?: string) => (depositLink(l, of) ? depositOfLead(l, of) : 0) + askPaidTotal(l, of);

/** `of`: as `paidUpFront`. */
export function depositOfLead(l: Paying, of?: string) {
  const kind = l.kind ?? "";
  const link = depositLink(l, of);
  const quote = l.quotes?.findLast((q) => sameJob(l, q.at, of));
  const asked = askRefs(l);
  const paid = (l.events ?? []).filter((e) => e.kind === "payment" && e.note === "Deposit" && !(e.ref && asked.has(e.ref)));
  // The one the lead's Stripe link names, else the latest: a returning client has an older deposit on the log too.
  const logged = (paid.find((e) => e.ref && link?.endsWith(e.ref)) ?? paid.findLast((e) => sameJob(l, e.at, of)))?.amount;
  if (logged !== undefined) return logged;
  // A 0 logged is a quote from his own lines that set no deposit: kept as 0, never swapped for the session's usual one.
  // The newest is this job's, also where its session was booked before they wrote again.
  if (link) return l.events?.findLast((e) => e.deposit !== undefined && (sameJob(l, of) || sameJob(l, e.at, of)))?.deposit ?? depositWas(kind);
  return quote ? (quote.deposit ?? depositWas(kind)) : depositFor(kind);
}
/** Lines that fit above the notes block on the page. */
export const MAX_LINES = 8;
/** Rows that fit on design B, the deposit row counted. */
export const MAX_INVOICE_ROWS = 4;
export const THANKS_NOTES: [string, string, string] = [
  "Thanks for having me back.",
  "Always a blast with you guys.",
  "Can't wait for the next one.",
];
/** The KV key of his sealed invoice details (name, address, EIN): the repo is public, so they live there and nowhere in the code.
    Written by `app/api/leads/invoice-from`, read by the contract (`app/api/contract`). */
export const FROM_KEY = "leads:invoice-from";
/** The photo's KV key: `invoice-photo:` and 32 hex of its SHA-256. */
export const PHOTO_KEY = /^invoice-photo:[0-9a-f]{32}$/;

/** "2026-11-06" as "1126". */
export const mmyy = (date: string) => date.slice(5, 7) + date.slice(2, 4);
/** The number for an invoice dated `date` when `taken` invoices already carry that month: 1126, 1126-2, 1126-3. */
export const invoiceNo = (date: string, taken: number) => (taken > 0 ? `${mmyy(date)}-${taken + 1}` : mmyy(date));
/** How many of the month's numbers a typed `no` uses up: "1126" 1, "1126-3" 3, and 0 for one outside the month's own format ("11262"). */
/** A quote's number in its own series: Q1226, Q1226-2. Invoice numbers never skip for a quote turned down. */
export const quoteNo = (date: string, taken: number) => `Q${invoiceNo(date, taken)}`;
export const takenBy = (no: string, date: string) =>
  no === mmyy(date) ? 1 : Number(no.match(new RegExp(`^${mmyy(date)}-(\\d+)$`))?.[1] ?? 0);

const cents = (n: number) => Math.round(n * 100) / 100;
export const subtotal = (lines: InvoiceLine[]) => cents(lines.reduce((s, l) => s + l.qty * l.rate, 0));
/** What its payments add up to, the deposit (`paid`) not counted. */
export const paidIn = (i: Pick<Invoice, "payments">) => cents((i.payments ?? []).reduce((s, p) => s + p.amount, 0));
/** What is left to pay: the lines, less the deposit and every payment since. */
export const balance = (i: Pick<Invoice, "lines" | "paid" | "payments">) => cents(subtotal(i.lines) - i.paid - paidIn(i));
/** Dollars and cents, the minus before the sign: -$50.00, never $-50.00. */
export const usd = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "2026-11-09" as "9 Nov", or "9 Nov 2026". */
export const shortDate = (iso: string, year = false) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[m - 1]}${year ? ` ${y}` : ""}`;
};
/** Whole dollars bare, cents when there are some: $1,500 and $1,500.50. The minus is a hyphen: WinAnsi has no U+2212. */
export const usdTrim = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7 ? cents(v) : null);

/** What the desk sent, checked, or why not. */
/** `no` is there only when he typed his own number (one sent before the desk made invoices, like 11262). */
export function cleanInvoice(v: unknown): (Omit<Invoice, "no" | "at"> & { no?: string }) | { error: string } {
  const o = asRecord(v);
  const no = text(o.no, 12);
  if (no && !/^\d{4,6}(-\d{1,2})?$/.test(no)) return { error: "Bad invoice number." };
  const typed = no ? { no } : {};
  const date = text(o.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) return { error: "Bad date." };
  if (!Array.isArray(o.lines) || !o.lines.length || o.lines.length > MAX_LINES) return { error: `One to ${MAX_LINES} lines.` };
  const lines: InvoiceLine[] = [];
  for (const raw of o.lines) {
    const l = asRecord(raw);
    const qty = amount(l.qty),
      rate = amount(l.rate),
      desc = text(l.desc, 48);
    if (!desc || qty === null || rate === null) return { error: "Every line needs a description, a quantity and a rate." };
    lines.push({ desc, qty, rate });
  }
  const paid = amount(o.paid ?? 0);
  if (paid === null || paid < 0) return { error: "Bad deposit." };
  const notes = text(o.notes, 600);
  if (o.b === undefined) return { date, lines, paid, ...(notes ? { notes } : {}), ...typed };
  const b = cleanDetails(
    o.b,
    o.lines.map((l) => asRecord(l).sub),
  );
  if ("error" in b) return b;
  if (lines.length + (paid ? 1 : 0) > MAX_INVOICE_ROWS)
    return { error: `${MAX_INVOICE_ROWS} rows fit on this invoice, the deposit counted.` };
  lines.forEach((l, i) => {
    const sub = text(b.subs[i], 60);
    if (sub) l.sub = sub;
  });
  return { date, lines, paid, b: b.b, ...typed };
}

/** A new quote checked: an invoice's checks, design B required, no typed number and no deposit taken off. */
export function cleanQuote(v: unknown): Omit<Invoice, "no" | "at"> | { error: string } {
  const q = cleanInvoice({ ...asRecord(v), no: undefined, paid: 0 });
  if ("error" in q) return q;
  if (!q.b) return { error: "A quote needs the page." };
  return q;
}

/** A quote's number starts with Q (`quoteNo`); an invoice's never does. */
export const isQuote = (i: Pick<Invoice, "no">) => i.no.startsWith("Q");

/** The desk's chip for an invoice or a quote: its state with the day, "Sent Dec 12", "Paid Dec 16", "Overdue 3 days".
 *  `day` writes an ISO time as the desk does; `today` is Pacific YYYY-MM-DD. */
export function stateChip(i: Invoice | Quote, today: string, day: (iso: string) => string): { s: DocState; label: string } {
  const s = isQuote(i) ? quoteState(i) : invoiceState(i, today);
  if (s === "Overdue") {
    const n = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${dueOf(i)}T12:00:00Z`)) / DAY_MS);
    return { s, label: `Overdue ${n} day${n === 1 ? "" : "s"}` };
  }
  const when = s === "Paid" ? paidOn(i) : s === "Sent" ? i.sentAt : s === "Canceled" ? i.canceledAt : undefined;
  return { s, label: when ? `${s} ${day(when)}` : s };
}

const monthPT = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
/** Money > Invoices' three tiles: what open invoices still owe, the overdue part of that, and what came in on invoices
 *  this month (Pacific): payment rows, and the rest of one marked paid by hand. Booking deposits are not on an invoice's rows. */
export function deskTotals(invs: Invoice[], today: string) {
  let left = 0,
    over = 0,
    paid = 0;
  for (const i of invs) {
    if (isOpen(i)) {
      left += balance(i);
      if (overdue(i, today)) over += balance(i);
    }
    for (const p of i.payments ?? []) if (monthPT(p.at) === today.slice(0, 7)) paid += p.amount;
    if (i.paidAt && monthPT(i.paidAt) === today.slice(0, 7)) paid += Math.max(0, balance(i));
  }
  return { left: cents(left), over: cents(over), paid: cents(paid) };
}

/** The words design B puts on the page, for the sheet's preview and the PDF alike. A quote is titled QUOTE, is valid until its
 *  day, and says what books the date where an invoice has the bank. An invoice's deposit and later payments are one row, so a
 *  payment never adds a row to a full page; what is left is the big number. `deposit`: what books a quote's date. */
export function pageWords(inv: Invoice, deposit = 0) {
  const q = isQuote(inv),
    taken = inv.paid + paidIn(inv),
    left = balance(inv);
  return {
    title: q ? "QUOTE" : "INVOICE",
    to: q ? "Prepared for" : "Billed to",
    taken:
      q || !taken
        ? null
        : { t: paidIn(inv) ? "Paid to date" : "Deposit received", sub: paidIn(inv) ? "" : (inv.b?.depositNote ?? ""), n: -taken },
    total: q ? "Total" : left <= 0 ? "Paid in full" : "Total due",
    amount: q ? subtotal(inv.lines) : Math.max(0, left),
    due: q ? "Valid until " : "Due ",
    book: q ? [deposit ? `Deposit ${usdTrim(deposit)} holds the date.` : "A deposit holds the date.", "Balance after the shoot."] : null,
  };
}

const unit = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
function cleanDetails(v: unknown, subs: unknown[]): { b: InvoiceDetails; subs: unknown[] } | { error: string } {
  const o = asRecord(v),
    to = asRecord(o.to),
    c = asRecord(o.crop);
  const due = text(o.due, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || isNaN(Date.parse(due))) return { error: "Bad due date." };
  const photo = text(o.photo, 60);
  if (!PHOTO_KEY.test(photo)) return { error: "Add a photo." };
  const x = unit(c.x, 0, 1),
    y = unit(c.y, 0, 1),
    z = unit(c.z, 1, 3);
  if (x === null || y === null || z === null) return { error: "Bad framing." };
  const name = text(to.name, 60);
  if (!name) return { error: "Who is it billed to?" };
  const note = Array.isArray(o.note) ? o.note : [];
  return {
    b: {
      due,
      photo,
      crop: { x, y, z },
      tone: o.tone === "light" ? "light" : "dark",
      to: { name, company: text(to.company, 60), email: text(to.email, 80) },
      project: text(o.project, 40),
      caption: text(o.caption, 40),
      note: [0, 1, 2].map((i) => text(note[i], 44)) as [string, string, string],
      depositNote: text(o.depositNote, 60),
    },
    subs,
  };
}

const FROM_KEYS = [
  "name",
  "a1",
  "a2",
  "a3",
  "email",
  "phone",
  "ein",
  "signoff",
  "notes",
  "bank",
  "routing",
  "account",
  "late",
  "tax",
] as const;
export function cleanFrom(v: unknown): InvoiceFrom {
  const o = asRecord(v);
  return Object.fromEntries(FROM_KEYS.map((k) => [k, text(o[k], k === "notes" ? 600 : 80)])) as InvoiceFrom;
}

/** How many invoices carry a month's number (`invoices:1126`), so the next is 1126-2. */
export const invoiceCountKey = (date: string) => `invoices:${mmyy(date)}`;
export const invoicesTaken = async (kv: Pick<KV, "get">, date: string) => Number(await kv.get(invoiceCountKey(date))) || 0;
/** The same count for quotes (`quotes:1126`), apart from the invoices'. */
export const quoteCountKey = (date: string) => `quotes:${mmyy(date)}`;
export const quotesTaken = async (kv: Pick<KV, "get">, date: string) => Number(await kv.get(quoteCountKey(date))) || 0;
