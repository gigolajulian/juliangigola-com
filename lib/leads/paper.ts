/* ── a paper: a quote or an invoice ───────────────────────────────
 * Every rule about one lives here (words in GLOSSARY.md): making it and what that does to the lead, whether it may still go and
 * why not, and marking it sent with the stage it moves to. Each takes a lead and answers with a lead or a reason. No fetch,
 * store or React: numbers and times come in, so a patch can be folded twice. The desk, the send route, the Gmail sync and
 * PATCH /api/leads all ask here.
 * ─────────────────────────────────────────────────────────────── */
import type { Refused } from "@/lib/http";
import {
  balance,
  depositOfLead,
  isQuote,
  isSettled,
  MAX_INVOICE_ROWS,
  namesInvoice,
  namesQuote,
  subtotal,
  usd,
  usdTrim,
  type Invoice,
  type Quote,
} from "@/lib/leads/invoice";
import type { Lead, LeadEvent, Stage } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

export type DocKind = "quote" | "invoice";
export type Doc = Invoice | Quote;

/** Every paper of one kind on the lead. */
export const papersOf = (l: Lead, kind: DocKind): Doc[] => (kind === "quote" ? l.quotes : l.invoices) ?? [];
/** One paper by its number. */
export const paperBy = (l: Lead, no?: string): Doc | undefined => [...(l.quotes ?? []), ...(l.invoices ?? [])].find((d) => d.no === no);
/** One paper for the send lock, on every screen. Its time too: a number can come back after a paper is deleted. */
export const paperId = (leadId: string | undefined, d: Doc) => `${leadId}:${d.no}:${d.at}`;
/** What a paper says, to compare two copies of it. A quote's page also shows the lead's deposit. */
export const paperSays = (l: Lead, kind: DocKind, d: Doc) =>
  JSON.stringify([d.date, d.lines, d.paid, d.payments ?? [], d.b, kind === "quote" ? depositOfLead({ ...l, quotes: [d] }) : 0]);
/** The big number on the paper: a quote's total, an invoice's balance. */
export const docAmount = (kind: DocKind, doc: Pick<Invoice, "lines" | "paid" | "payments">) =>
  usdTrim(kind === "quote" ? subtotal(doc.lines) : balance(doc));
/** "Quote Q1226", "Invoice 1226". */
export const paperName = (d: Pick<Doc, "no">) => `${isQuote(d) ? "Quote" : "Invoice"} ${d.no}`;

const names = (text: string | undefined, d: Doc) => !!text && (isQuote(d) ? namesQuote : namesInvoice)(text, d.no);
const log = (l: Lead, ...events: LeadEvent[]) => [...l.events, ...events].slice(-50);

/* ── making one ── */

/** The lead's price, typed or brought by a new quote. The yes was to the old price. */
export const setPrice = (l: Lead, price: number | null, at: string): Lead => ({
  ...l,
  quote: price ?? undefined,
  ...((price ?? undefined) !== l.quote ? { quoteYes: undefined } : {}),
  events: log(l, { at, kind: "quote", note: price === null ? "" : String(price) }),
});

type Page = Omit<Invoice, "no" | "at">;
/** `price`: his own beside a quote, else its total. `from`: the quote an invoice is made of, on the day `date`. */
export type Make = { no: string; at: string } & ({ quote: Page; price?: number | null } | { invoice: Page } | { from: string; date: string });

/** The lead with a new paper on it, numbered `no`, or why there is none. */
export function makePaper(l: Lead, m: Make): Lead | Refused {
  const { no, at } = m;
  if (paperBy(l, no)) return { error: `${paperName({ no })} is already on this lead.`, status: 409 };
  if ("quote" in m) {
    // A new quote is the lead's price, from whichever screen made it, and any yes was to the one before.
    const priced = setPrice(l, m.price ?? subtotal(m.quote.lines), at);
    const made: Quote = { ...m.quote, no, at, deposit: depositOfLead({ ...l, quotes: undefined }) };
    return {
      ...priced,
      quotes: [...(l.quotes ?? []), made],
      quoteYes: undefined,
      events: log(priced, { at, kind: "invoice", note: `Quote ${no}, ${usd(subtotal(made.lines))}` }),
    };
  }
  if ("invoice" in m) {
    const made: Invoice = { ...m.invoice, no, at };
    return { ...l, invoices: [...(l.invoices ?? []), made], events: log(l, { at, kind: "invoice", note: `${no}, ${usd(balance(made))} due` }) };
  }
  // Its lines and page, that day's date, due in 7 days, the site deposit taken off as the sheet does.
  const q = l.quotes?.find((x) => x.no === m.from);
  if (!q) return { error: "No such quote.", status: 404 };
  if (q.invoicedAs) return { error: `That quote is invoice ${q.invoicedAs} already.`, status: 409 };
  const paid = l.deposit ? depositOfLead(l) : 0;
  if (q.lines.length + (paid ? 1 : 0) > MAX_INVOICE_ROWS)
    return { error: `${MAX_INVOICE_ROWS} rows fit on an invoice, the deposit counted. Make this one from the invoice sheet.`, status: 400 };
  const due = new Date(Date.parse(`${m.date}T12:00:00Z`) + 7 * DAY_MS).toISOString().slice(0, 10);
  const made: Invoice = { no, at, date: m.date, lines: q.lines, paid, ...(q.b ? { b: { ...q.b, due } } : {}) };
  return {
    ...l,
    invoices: [...(l.invoices ?? []), made],
    quotes: l.quotes!.map((x) => (x === q ? { ...x, invoicedAs: no } : x)),
    events: log(l, { at, kind: "invoice", note: `${no} from quote ${q.no}, ${usd(balance(made))} due` }),
  };
}

/* ── whether it may go ── */

/** Out already: marked, or named by a mail of his on the log (the sync marked no quotes before 2026-12-29). A mail the desk sent
    says itself which paper it carried, so its words count for nothing. */
export const isOut = (l: Lead, d: Doc) => !!d.sentAt || l.events.some((e) => e.kind === "replied" && e.paper === undefined && names(e.note, d));

/** `go`: this paper goes; null: none is made yet, make it and it goes. Else why nothing goes, and `over` when there is nothing left to send. */
export type Go = { go: Doc | null } | { say: string; over: boolean };

/**
 * Whether paper `no` (none yet: undefined) may go, read from the lead as the server has it. `seen`: the lead that was on screen
 * at the press, so a paper that changed since stays; `moved`: a paper made now would start from other numbers than the ones shown.
 */
export function mayGo(at: Lead, kind: DocKind, no: string | undefined, seen?: { lead: Lead; moved?: boolean }): Go {
  const all = papersOf(at, kind);
  const it = no ? all.find((d) => d.no === no) : all.findLast((d) => seen && !papersOf(seen.lead, kind).some((x) => x.no === d.no));
  const stop = (say: string) => ({ say, over: false });
  const over = (say: string) => ({ say, over: true });
  if (it && isOut(at, it)) return over(`${paperName(it)} is already sent. Nothing more went out.`);
  if (!no) {
    if (it) return stop(`${paperName(it)} was made on another screen. Nothing was sent. Check it, then send.`);
    return seen?.moved ? stop("The numbers on this lead changed. Nothing was sent. Check them, then send.") : { go: null };
  }
  if (!it) return over(`${paperName({ no })} is no longer on this lead. Nothing was sent.`);
  if (kind === "invoice" && (isSettled(it) || balance(it) <= 0)) return over(`${paperName(it)} is paid. Nothing was sent.`);
  const was = seen && papersOf(seen.lead, kind).find((d) => d.no === no);
  if (was && paperSays(at, kind, it) !== paperSays(seen.lead, kind, was))
    return stop(`${paperName(it)} changed: it is ${docAmount(kind, it)} now. Nothing was sent. Check it, then send.`);
  return { go: it };
}

/** The Gmail draft last made for a paper. One from before drafts carried a number (2026-12-30) is known by its words. */
export const draftOf = (l: Lead, d: Doc) =>
  l.events.findLast((e) => e.kind === "drafted" && e.at >= d.at && (e.paper === undefined ? names(e.note, d) : e.paper === d.no))?.ref;
/** The paper a Gmail draft was made for: undefined for an ordinary mail, whatever its words. */
export const paperOnDraft = (l: Lead, draftId: string) => {
  const e = l.events.find((x) => x.kind === "drafted" && x.ref === draftId);
  const d = e?.paper ? paperBy(l, e.paper) : undefined;
  return d && d.at <= e!.at ? d : undefined;
};

/* ── sent ── */

/** Where sending the paper moves the job. Only from the steps it answers: a second quote on a booked job, or an invoice before
    the shoot, moves nothing. */
const SENDS: Record<DocKind, { from: readonly Stage[]; to: Stage }> = {
  quote: { from: ["Inquiry", "Replied", "Call booked"], to: "Quoted" },
  invoice: { from: ["Shot"], to: "Invoiced" },
};
/** Sending it moves the lead on, from the stage it is on now. */
export const movesTo = (kind: DocKind, stage: Stage): Stage | null => (SENDS[kind].from.includes(stage) ? SENDS[kind].to : null);

/**
 * Marks what a sent mail carried and moves the stage: `no`, the paper the desk sent, or `words`, the subject and attachment names
 * of a mail sent outside it. The same lead back when there is nothing left to mark, so two readers of one mail mark it once.
 */
export function markSent(l: Lead, by: { no: string } | { words: string }, at: string, ref?: string): Lead {
  const hits = (kind: DocKind) => papersOf(l, kind).filter((d) => !d.sentAt && ("no" in by ? d.no === by.no : names(by.words, d)));
  const quotes = hits("quote");
  const invoices = hits("invoice");
  if (!quotes.length && !invoices.length) return l;
  // One mail can name both: the move is the one this stage takes.
  const to = l.outcome ? null : ((quotes.length ? movesTo("quote", l.stage) : null) ?? (invoices.length ? movesTo("invoice", l.stage) : null));
  const mark = <T extends Doc>(all: T[], hit: Doc[]) => all.map((d) => (hit.includes(d) ? { ...d, sentAt: at } : d));
  return {
    ...l,
    ...(quotes.length ? { quotes: mark(l.quotes!, quotes) } : {}),
    ...(invoices.length ? { invoices: mark(l.invoices!, invoices) } : {}),
    ...(to ? { stage: to, stageAt: at, flags: l.flags?.filter((f) => f !== "no-deposit") } : {}),
    events: log(
      l,
      ...invoices.map((d) => ({ at, kind: "invoice" as const, ref, note: `${d.no} sent` })),
      ...(to ? [{ at, kind: "stage" as const, note: to }] : []),
    ),
  };
}
