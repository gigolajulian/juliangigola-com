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
  paidUpFront,
  isOpen,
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
import { depositOfLines } from "@/lib/leads/quote-lines";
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
  JSON.stringify([d.date, d.lines, d.paid, d.payments ?? [], d.b, kind === "quote" ? depositOfLead({ ...l, quotes: [d] }, d.at) : 0]);
/** The big number on the paper: a quote's total, an invoice's balance. */
export const docAmount = (kind: DocKind, doc: Pick<Invoice, "lines" | "paid" | "payments">) =>
  usdTrim(kind === "quote" ? subtotal(doc.lines) : balance(doc));
/** "Quote Q1226", "Invoice 1226". */
export const paperName = (d: Pick<Doc, "no">) => `${isQuote(d) ? "Quote" : "Invoice"} ${d.no}`;

const names = (text: string | undefined, d: Doc) => !!text && (isQuote(d) ? namesQuote : namesInvoice)(text, d.no);
const log = (l: Lead, ...events: LeadEvent[]) => [...l.events, ...events].slice(-50);

/* ── making one ── */

const sameLines = (a: Invoice["lines"], b: Invoice["lines"]) => {
  const says = (ls: Invoice["lines"]) => JSON.stringify(ls.map((x) => [x.desc.trim(), subtotal([x])]));
  return says(a) === says(b);
};
/** What a quote with these lines says books the date. Paid already: what was paid. Site rates: what booking charges for the same
    picks (`depositOfLines`). Else the session's own. `was`: the quote as made, which keeps its deposit until a line changes, and
    for good where his own lines set none (0). */
export const depositOnQuote = (l: Lead, lines: Invoice["lines"], was?: Quote): number =>
  was && (was.deposit === 0 || sameLines(was.lines, lines))
    ? depositOfLead({ ...l, quotes: [was] }, was.at)
    : ((paidUpFront(l, was?.at) ? undefined : depositOfLines(lines)) ?? depositOfLead({ ...l, quotes: undefined }, was?.at));

/** The lead's price, typed or brought by a new quote. The yes was to the old price. */
export const setPrice = (l: Lead, price: number | null, at: string): Lead => ({
  ...l,
  quote: price ?? undefined,
  ...((price ?? undefined) !== l.quote ? { quoteYes: undefined } : {}),
  events: log(l, { at, kind: "quote", note: price === null ? "" : String(price) }),
});

type Page = Omit<Invoice, "no" | "at">;
/** `price`: his own beside a quote, else its total. `ours`: whether a time is this job's (`jobOf`), so a new quote leaves an earlier
    shoot's alone. `from`: the quote an invoice is made of, on the day `date`. */
/** `extra`: lines on top of the quote's, checked by the caller (the connector's make_invoice). `by`: Claude made it, for the timeline. */
export type Make = { no: string; at: string; by?: "claude" } & (
  | { quote: Page; price?: number | null; ours?: (at: string) => boolean; deposit?: number }
  | { invoice: Page }
  | { from: string; date: string; extra?: Page["lines"] }
);

/** The lead with a new paper on it, numbered `no`, or why there is none. */
export function makePaper(l: Lead, m: Make): Lead | Refused {
  const { no, at } = m;
  const by = m.by ? { by: m.by } : {};
  if (paperBy(l, no)) return { error: `${paperName({ no })} is already on this lead.`, status: 409 };
  if ("quote" in m) {
    // A new quote is the lead's price, from whichever screen made it, and any yes was to the one before.
    const priced = setPrice(l, m.price ?? subtotal(m.quote.lines), at);
    const made: Quote = { ...m.quote, no, at, deposit: m.deposit ?? depositOnQuote(l, m.quote.lines) };
    return {
      ...priced,
      // One quote counts at a time: every older one of this job is replaced, sent or not. One that became an invoice stays that.
      quotes: [...(l.quotes ?? []).map((q) => (q.invoicedAs || q.replacedBy || (m.ours && !m.ours(q.at)) ? q : { ...q, replacedBy: no })), made],
      quoteYes: undefined,
      events: log(priced, { at, kind: "invoice", note: `Quote ${no}, ${usd(subtotal(made.lines))}`, ...by }),
    };
  }
  if ("invoice" in m) {
    const made: Invoice = { ...m.invoice, no, at };
    return { ...l, invoices: [...(l.invoices ?? []), made], events: log(l, { at, kind: "invoice", note: `${no}, ${usd(balance(made))} due`, ...by }) };
  }
  // Its lines and page, that day's date, due in 7 days, the site deposit taken off as the sheet does.
  const q = l.quotes?.find((x) => x.no === m.from);
  if (!q) return { error: "No such quote.", status: 404 };
  if (q.invoicedAs) return { error: `That quote is invoice ${q.invoicedAs} already.`, status: 409 };
  if (q.replacedBy) return { error: `Quote ${q.no} was replaced by ${q.replacedBy}.`, status: 409 };
  const paid = paidUpFront(l, q.at);
  const lines = [...q.lines, ...("extra" in m && m.extra ? m.extra : [])];
  if (lines.length + (paid ? 1 : 0) > MAX_INVOICE_ROWS)
    return { error: `${MAX_INVOICE_ROWS} rows fit on an invoice, the deposit counted. Make this one from the invoice sheet.`, status: 400 };
  const due = new Date(Date.parse(`${m.date}T12:00:00Z`) + 7 * DAY_MS).toISOString().slice(0, 10);
  const made: Invoice = { no, at, date: m.date, lines, paid, ...(q.b ? { b: { ...q.b, due } } : {}) };
  return {
    ...l,
    invoices: [...(l.invoices ?? []), made],
    quotes: l.quotes!.map((x) => (x === q ? { ...x, invoicedAs: no } : x)),
    events: log(l, { at, kind: "invoice", note: `${no} from quote ${q.no}, ${usd(balance(made))} due`, ...by }),
  };
}

/* ── changing one ── */

/** Why a paper is only for reading now, or null. */
export function locked(l: Lead, d: Doc): string | null {
  const name = paperName(d);
  if (d.canceledAt) return `${name} is canceled. Restore it first.`;
  if ("invoicedAs" in d && d.invoicedAs) return `${name} is invoice ${d.invoicedAs} already.`;
  if ("replacedBy" in d && d.replacedBy) return `${name} was replaced by ${d.replacedBy}.`;
  if (isOut(l, d)) return `${name} is sent, so it can't be changed. ${isQuote(d) ? "A new quote replaces it." : "Cancel it and make a new one."}`;
  return !isQuote(d) && isSettled(d) ? `${name} is paid, so it can't be changed.` : null;
}

/** An unsent paper with a new page. Its number, the day it was made and the money on it stay; a quote's deposit follows its lines. */
export function editPaper(l: Lead, no: string, page: Page, at: string): Lead | Refused {
  const d = paperBy(l, no);
  if (!d) return { error: `${paperName({ no })} is not on this lead.`, status: 404 };
  const why = locked(l, d);
  if (why) return { error: why, status: 409 };
  const made: Quote = { ...d, ...page, no, at: d.at, editedAt: at };
  if (made.payments?.length && balance(made) < 0) return { error: "That is less than what is paid on it already.", status: 400 };
  const swap = <T extends Doc>(all?: T[]) => all?.map((x) => (x.no === no ? (made as T) : x));
  if (!isQuote(d))
    return { ...l, invoices: swap(l.invoices), events: log(l, { at, kind: "invoice", note: `${no} changed, ${usd(balance(made))} due` }) };
  if (!sameLines(d.lines, made.lines)) made.deposit = depositOnQuote(l, made.lines, d);
  // The lead's price is this quote's, and a yes was to the one before the change.
  const total = subtotal(made.lines);
  const priced = total === subtotal(d.lines) ? l : setPrice(l, total, at);
  return { ...priced, quotes: swap(l.quotes), events: log(priced, { at, kind: "invoice", note: `Quote ${no} changed, ${usd(total)}` }) };
}

/** `cancel`: an invoice with no payment on it counts nowhere, and nobody is mailed. `restore`: it is back exactly as it was.
    `told`: the client knows, so the reminder goes. A second tap changes nothing. */
export type Cancel = "cancel" | "restore" | "told";
export function cancelInvoice(l: Lead, no: string, what: Cancel, at: string): Lead | Refused {
  const d = l.invoices?.find((x) => x.no === no);
  if (!d) return { error: "No such invoice.", status: 404 };
  const put = (next: Invoice, ...events: LeadEvent[]): Lead => ({ ...l, invoices: l.invoices!.map((x) => (x === d ? next : x)), events: log(l, ...events) });
  if (what === "told") return d.canceledAt && !d.toldAt ? put({ ...d, toldAt: at }) : l;
  if (what === "restore") {
    if (!d.canceledAt) return l;
    const was = { ...d };
    delete was.canceledAt;
    delete was.toldAt;
    return put(was, { at, kind: "invoice", note: `${no} restored` });
  }
  if (d.canceledAt) return l;
  if (!canCancel(d)) return { error: `Invoice ${no} has a payment on it, so it can't be canceled.`, status: 409 };
  return put({ ...d, canceledAt: at }, { at, kind: "invoice", note: `${no} canceled` });
}
/** No payment on it. The booking deposit taken off is not one: it was paid for the date, not on this invoice. */
export const canCancel = (d: Invoice) => isOpen(d) && !d.payments?.length;
/** Canceled after it went out, and the client has not been told. */
export const mustTell = (l: Lead, d: Invoice) => !!d.canceledAt && !d.toldAt && isOut(l, d);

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
  // Off the table on another screen while this one waited.
  if (no && it?.canceledAt) return over(`${paperName(it)} is canceled. Nothing was sent.`);
  if (no && it && "replacedBy" in it && it.replacedBy) return over(`${paperName(it)} was replaced by ${it.replacedBy}. Nothing was sent.`);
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
const madeOf = (l: Lead, draftId: string) => l.events.find((x) => x.kind === "drafted" && x.ref === draftId);
/** The paper a Gmail draft was made for: undefined for an ordinary mail, whatever its words. */
export const paperOnDraft = (l: Lead, draftId: string) => {
  const e = madeOf(l, draftId);
  const d = e?.paper ? paperBy(l, e.paper) : undefined;
  return d && d.at <= e!.at ? d : undefined;
};
/** The paper changed after this draft was made: only the client's page, which writes the draft again, knows it holds the new page. */
export const outdated = (l: Lead, draftId: string, d: Doc) => !!d.editedAt && (madeOf(l, draftId)?.at ?? "") < d.editedAt;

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
  // One mail can name both: the move is the one this stage takes. A canceled invoice he mailed from Gmail moves nothing.
  const to = l.outcome ? null : ((quotes.length ? movesTo("quote", l.stage) : null) ?? (invoices.some((d) => !d.canceledAt) ? movesTo("invoice", l.stage) : null));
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
