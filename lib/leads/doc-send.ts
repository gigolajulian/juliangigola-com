/* ── the quote or invoice a lead is waiting for ───────────────────
 * What the lead page's step sends in place (`components/leads/send-doc.tsx`): which paper, from what, and the words that go
 * with it. The rules of the paper itself are in `lib/leads/paper.ts`. Pure, no React.
 * ─────────────────────────────────────────────────────────────── */
import { mailable } from "@/lib/leads/lead-crm";
import { endDay, ymdPT, plusDays } from "@/lib/leads/lead-desk";
import { balance, paidUpFront, dueOf, isBilled, isOpen, sameJob, shortDate, subtotal, usdTrim, type Invoice, type InvoiceDetails, type InvoiceLine, type Quote } from "@/lib/leads/invoice";
import { dealOf, myMove, rank, type Lead } from "@/lib/leads/leads";
import { docAmount, isOut, movesTo, type DocKind } from "@/lib/leads/paper";
import { photoCount } from "@/lib/proofs/extra-photo";
import { bookedBoth, siteRateOf } from "@/lib/leads/rates";

export { docAmount, movesTo, type DocKind };
/** `made`: written already and not sent, so it goes as it is and never twice. `from`: the quote an invoice is made of. */
export type DocToSend = { kind: DocKind; made?: Invoice | Quote; from?: Quote };

const newest = <T extends { at: string }>(a: T[]) => [...a].sort((x, y) => x.at.localeCompare(y.at)).at(-1);

/** The paper of one kind as it stands on the lead: the one already written and not sent, else what a new one starts from.
    One past its day is not sent as it is. */
export function docOf(l: Lead, kind: DocKind, now: number): DocToSend {
  const ready = (d: Invoice | Quote) => !isOut(l, d) && dueOf(d) >= ymdPT(now);
  // An earlier job's quote is not this one's, left open or not.
  const live = (q: Quote) => !q.invoicedAs && !q.replacedBy && sameJob(l, q.at);
  if (kind === "quote") return { kind, made: newest((l.quotes ?? []).filter((q) => ready(q) && live(q))) };
  const made = newest((l.invoices ?? []).filter((i) => ready(i) && isOpen(i)));
  return { kind, made, from: made ? undefined : newest((l.quotes ?? []).filter(live)) };
}

/** The paper this lead is waiting for, by its stage and not by who wrote last: someone who asks for the invoice still gets it.
    Null when there is none, when one is out already, and for a collab, which has no bill. */
export function docToSend(l: Lead, now: number): DocToSend | null {
  if (!mailable(l.email) || l.trashedAt || dealOf(l) === "collab") return null;
  const step = myMove(l, now);
  if (step === "Send the quote") return l.quotes?.some((q) => !q.replacedBy && isOut(l, q)) ? null : docOf(l, "quote", now);
  if (step === "Send invoice") {
    const doc = docOf(l, "invoice", now);
    return doc.made || !l.invoices?.some(isBilled) ? doc : null;
  }
  return null;
}

/** The paper he can send ahead of its step: a quote until one is out for good, an invoice for a shoot with none open, or whose only one was canceled. */
export function docOffer(l: Lead): DocKind | null {
  if (!mailable(l.email) || l.trashedAt || l.outcome || dealOf(l) === "collab") return null;
  if (rank(l.stage) < rank("Quoted")) return "quote";
  if (l.stage === "Invoiced") return l.invoices?.length && !l.invoices.some(isBilled) ? "invoice" : null;
  return l.stage === "Shot" && !l.invoices?.some(isOpen) ? "invoice" : null;
}

export type DocFields = { desc: string; amount: string; photos: string; paid: string };
/** What a new paper starts with: the price on the lead, else the session's rate today, and the photos that session gives. An
    invoice made from a quote starts at the quote's total, with the deposit taken off as the desk's own button does. */
export function fieldsOf(l: Lead, doc: DocToSend): DocFields {
  const rate = siteRateOf(l.kind);
  const both = bookedBoth(l);
  const price = doc.from ? subtotal(doc.from.lines) : (l.quote ?? rate?.price);
  return {
    desc: both ? both.name : (rate?.name ?? "Photography"),
    amount: price == null ? "" : String(price),
    photos: String(photoCount(both ? [both.photos] : rate?.includes) ?? ""),
    paid: doc.kind === "invoice" ? String(paidUpFront(l, doc.from?.at)) : "0",
  };
}
/** The lines as typed. One line of a quote takes a new total; a quote with more lines keeps its own (`amount` is then not asked). */
export function linesOf(l: Lead, doc: DocToSend, f: DocFields): InvoiceLine[] {
  const rate = Number(f.amount) || 0;
  if (doc.from) return doc.from.lines.length > 1 ? doc.from.lines : [{ ...doc.from.lines[0], qty: 1, rate }];
  // Graduation's are "edited" on the site, every other session's "retouched".
  const word = siteRateOf(l.kind)?.includes?.some((x) => /edited photos$/.test(x)) ? "edited" : "retouched";
  const n = Number(f.photos);
  return [{ desc: f.desc.trim(), ...(n ? { sub: `${n} ${word} photo${n === 1 ? "" : "s"}` } : {}), qty: 1, rate }];
}

/** What a new paper's page says beside its lines, the photo apart: who it is for, the first line and the shoot day under it,
    his thanks, the deposit's note. The desk's step and the connector start from the same one. `shoot`: the lead's shoot day. */
export const pageOf = (l: Pick<Lead, "name" | "email" | "company">, lines: InvoiceLine[], due: string, shoot?: string): Omit<InvoiceDetails, "photo" | "crop" | "tone"> => ({
  due,
  to: { name: l.name, company: l.company ?? "", email: l.email },
  project: (l.company || l.name).slice(0, 40),
  caption: [lines[0]?.desc, shoot ? shortDate(ymdPT(Date.parse(shoot.length === 10 ? `${shoot}T20:00:00Z` : shoot)), true) : ""].filter(Boolean).join(" · ").slice(0, 40),
  note: ["Thank you.", "", ""],
  depositNote: "Paid at booking",
});

/** A PDF's name as a mail header takes it: "QUOTE Q1226 - JOSE.pdf". */
export const mailName = (name: string) =>
  `${name
    .replace(/\.pdf$/i, "")
    .normalize("NFD")
    .replace(/[^\w .,&'()-]/g, "")
    .trim()
    .slice(0, 90)}.pdf`;

/** Its first day and its last: due, or good until, 7 days on (Julian, 2026-12-04). */
export const docDays = (now: number) => ({ date: ymdPT(now), due: plusDays(ymdPT(now), 7) });

/** The mail beside the paper. Only what is on the paper: no call, day or promise the record does not hold. */
export function docMail(kind: DocKind, first: string, doc: Pick<Invoice, "lines" | "paid" | "payments" | "date" | "b">): string {
  const total = usdTrim(subtotal(doc.lines));
  const left = balance(doc);
  const day = endDay(dueOf(doc)).replace(/, \d{4}$/, "");
  const what = doc.lines.map((x) => (x.sub ? `${x.desc} with ${x.sub.toLowerCase()}` : x.desc)).join(", ");
  const said =
    kind === "quote"
      ? `Your quote is attached: ${what}, ${total}. It is good until ${day}.\n\nIf it works for you, reply with a yes and the day you want.`
      : `Your invoice is attached: ${total}${subtotal(doc.lines) - left > 0 ? `, with ${usdTrim(subtotal(doc.lines) - left)} paid. That leaves ${usdTrim(left)}` : ""}, due ${day}.`;
  return `Hi ${first},\n\n${said}\n\nThank you,\nJulian`;
}
