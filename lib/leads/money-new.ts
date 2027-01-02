/* ── a quote or an invoice made by Claude, through the desk's own write ──
 * The connector's make_quote and make_invoice (`lib/admin/mcp.ts`). Both go through `patchLead`, the PATCH the desk's "New
 * quote" and "Make invoice" use, so the numbering, the re-read before the write and the replaced quotes are the desk's.
 * Both are drafts: nothing is sent, charged or marked sent, and the stage stays. The PDF is drawn by the desk from the saved
 * paper when it is opened. Prices come from the site's rates (`quote-lines.ts`), never from a model.
 * ─────────────────────────────────────────────────────────────── */
import { docDays, docOf, pageOf } from "@/lib/leads/doc-send";
import { balance, depositOfLead, invoiceState, isOpen, MAX_INVOICE_ROWS, paidIn, paidUpFront, quoteState, sameJob, subtotal, usd, type Crop, type Invoice, type Quote } from "@/lib/leads/invoice";
import { patchLead } from "@/lib/leads/lead-patch";
import { shootDay, ymdPT } from "@/lib/leads/lead-desk";
import { openLead, UNOPENABLE } from "@/lib/leads/lead-store";
import { leadUrl } from "@/lib/leads/lead-push";
import { handPayments, withJob, type Lead } from "@/lib/leads/leads";
import { readLog } from "@/lib/leads/activity-log";
import { jobOf } from "@/lib/leads/job";
import { keepPhoto } from "@/lib/leads/photo-store";
import { depositOnQuote, isOut } from "@/lib/leads/paper";
import { ASK_JULIAN, checkLines, noteRows, QUOTE_LINES, quoteLines, shotOf, underCeiling, type QuoteAsk, type QuoteSession } from "@/lib/leads/quote-lines";
import { logged } from "@/lib/utils";
import type { InboxKV as KV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";

/** A static file of the site by its path (`/work/gilt/03.jpg`), as the ASSETS binding serves it; null when it is not there. */
export type Asset = (src: string) => Promise<ArrayBuffer | null>;
type Ctx = { kv: KV; s: Sealer; now: number; asset?: Asset };
type No = { error: string };

const CENTER: Crop = { x: 0.5, y: 0.5, z: 1 };
export const deskLink = (id: string) => `https://juliangigola.com${leadUrl(id)}`;

async function leadOf(c: Ctx, id: string): Promise<Lead | No> {
  const l = await openLead(c.kv, c.s, id);
  if (l === undefined) return { error: UNOPENABLE };
  if (!l || l.trashedAt) return { error: "No such lead." };
  // The whole log: a lead keeps only its last events, and the one that opened this job may have dropped off.
  return withJob(l, jobOf(l, (await readLog(c.kv, c.s, id).catch(logged("money: log", id))) ?? []).all);
}

const dataUrl = (b: ArrayBuffer) => {
  const u = new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(s)}`;
};

/** The photo a new paper starts with, as the desk's step does: the lead's last paper's, else his frame for the session. */
async function photoFor(c: Ctx, l: Lead, session?: QuoteSession) {
  const last = [...(l.invoices ?? []), ...(l.quotes ?? [])].filter((i) => i.b).sort((a, b) => a.at.localeCompare(b.at)).at(-1)?.b;
  if (last) return { photo: last.photo, crop: last.crop, tone: last.tone };
  const shot = shotOf(session);
  const got = c.asset ? await c.asset(shot.src) : null;
  if (!got) return { error: "Could not load the photo for the page. Make it on the desk." };
  return { photo: await keepPhoto(c.kv, c.s, dataUrl(got)), crop: CENTER, tone: shot.tone };
}

const out = (d: Invoice | Quote) => ({ no: d.no, date: d.date, lines: d.lines.map(({ desc, sub, qty, rate }) => ({ desc, sub, qty, rate })), total: subtotal(d.lines) });

/** make_quote: a draft quote on the lead. A retry of the same quote hands the open one back (`again`) and makes no second. */
export async function newQuote(c: Ctx, id: string, ask: QuoteAsk & { note?: unknown }) {
  const l = await leadOf(c, id);
  if ("error" in l) return l;
  const lines = quoteLines(ask);
  if ("error" in lines) return lines;
  const note = noteRows(ask.note);
  if ("error" in note) return note;
  // This job's newest live quote, sent or not: the same ask again after it went out must not replace it and clear their yes.
  const open = [...(l.quotes ?? [])].reverse().find((q) => !q.invoicedAs && !q.replacedBy && sameJob(l, q.at));
  const says = (ls: Invoice["lines"]) => JSON.stringify(ls.map((x) => [x.desc, x.sub ?? "", x.qty, x.rate]));
  // One not sent yet with a deposit from before extras counted is made again at today's, unless they said yes or paid.
  const stands = !!open && (ask.lines !== undefined || isOut(l, open) || !!l.quoteYes || paidUpFront(l) > 0 || open.deposit === depositOnQuote(l, lines));
  if (open && stands && says(open.lines) === says(lines) && JSON.stringify(open.b?.note) === JSON.stringify(note))
    return { quote: out(open), deposit: open.deposit, again: true, desk: deskLink(id) };
  const photo = await photoFor(c, l, typeof ask.session === "string" ? (ask.session as QuoteSession) : undefined);
  if ("error" in photo) return photo;
  const days = docDays(c.now);
  const page = { date: days.date, lines, paid: 0, b: { ...pageOf(l, lines, days.due, shootDay(l)), note, ...photo } };
  // A session's deposit is the desk's rule (`depositOnQuote`): what the booking page would take for the same lines. A quote from his lines has no deposit of its own until he says one: the page then reads "A deposit holds the date".
  const deposit = !paidUpFront(l) && ask.lines !== undefined ? 0 : undefined;
  const r = await patchLead(c.kv, c.s, { id, rev: l.rev ?? 0, quoteDoc: page, quote: subtotal(lines) }, { by: "claude", deposit });
  if ("error" in r) return { error: r.error };
  const q = r.lead.quotes!.at(-1)!;
  const replaced = (r.lead.quotes ?? []).filter((x) => x.replacedBy === q.no && !l.quotes?.find((y) => y.no === x.no)?.replacedBy).map((x) => x.no);
  // A quote from lines (a wedding) prints the lead's deposit, as the desk's does: not handed to Claude as a figure to use.
  return { quote: out(q), ...(ask.lines === undefined ? { deposit: q.deposit } : {}), again: false, replaced, desk: deskLink(id) };
}

/** make_invoice: a draft invoice from the newest live quote (with `extra` lines on top), or from `lines` when there is none.
 *  The deposits paid come off once. Never more than the quote without extra lines; never with nothing left to pay. */
export async function newInvoice(c: Ctx, id: string, ask: { extra?: unknown; lines?: unknown; fromJulian?: unknown }) {
  const l = await leadOf(c, id);
  if ("error" in l) return l;
  // Any amount beyond the quote's own is his: never a rate a model filled in.
  if ((ask.lines !== undefined || ask.extra !== undefined) && ask.fromJulian !== true) return { error: ASK_JULIAN() };
  const doc = docOf(l, "invoice", c.now);
  if (doc.made) {
    if (ask.extra !== undefined || ask.lines !== undefined) return { error: `Invoice ${doc.made.no} is made and not sent. Change it on the desk.` };
    return { invoice: { ...out(doc.made), depositOff: doc.made.paid, left: balance(doc.made) }, again: true, desk: deskLink(id) };
  }
  // One open invoice at a time from here: a second for the same job (sent, or past its day) is the desk's call.
  const owed = (l.invoices ?? []).find((i) => isOpen(i));
  if (owed) return { error: `Invoice ${owed.no} is open, ${usd(balance(owed))} left. Make another one on the desk.` };
  // paidUpFront is the job's, not one invoice's: a second invoice would take the same deposit off again.
  const took = (l.invoices ?? []).find((i) => !i.canceledAt && i.paid > 0 && sameJob(l, i.at));
  if (took) return { error: `Invoice ${took.no} took the deposit off already. Make another one on the desk.` };
  const paid = paidUpFront(l);
  // A deposit paid by a Stripe link he pasted, on a quote that set none: what came in is not on the lead.
  if (l.deposit && depositOfLead(l) === 0) return { error: "A deposit was paid, but its quote set no amount, so what to take off is yours. Make this invoice on the desk." };
  const enough = (lines: Invoice["lines"]) => (subtotal(lines) - paid <= 0 ? { error: "What was paid covers it already: nothing to invoice." } : null);
  let r;
  if (doc.from) {
    if (ask.lines !== undefined) return { error: `Quote ${doc.from.no} is the job: give extra for lines on top of it, never its lines again.` };
    const extra = ask.extra === undefined ? [] : checkLines(ask.extra, QUOTE_LINES);
    if ("error" in extra) return extra;
    const all = underCeiling([...doc.from.lines, ...extra]);
    if ("error" in all) return all;
    const none = enough(all);
    if (none) return none;
    r = await patchLead(c.kv, c.s, { id, rev: l.rev ?? 0, quoteToInvoice: doc.from.no }, { by: "claude", extra: extra.length ? extra : undefined });
  } else {
    if (ask.extra !== undefined) return { error: "No live quote to add to. Give lines." };
    if (ask.lines === undefined) {
      const done = l.quotes?.findLast((q) => q.invoicedAs);
      return { error: done ? `Quote ${done.no} is invoice ${done.invoicedAs} already.` : "No quote on this lead. Give the lines." };
    }
    const lines = checkLines(ask.lines, MAX_INVOICE_ROWS - (paid ? 1 : 0));
    if ("error" in lines) return lines;
    const none = enough(lines);
    if (none) return none;
    const photo = await photoFor(c, l);
    if ("error" in photo) return photo;
    const days = docDays(c.now);
    const page = { date: days.date, lines, paid, b: { ...pageOf(l, lines, days.due, shootDay(l)), ...photo } };
    r = await patchLead(c.kv, c.s, { id, rev: l.rev ?? 0, invoice: page }, { by: "claude" });
  }
  if ("error" in r) return { error: r.error };
  const inv = r.lead.invoices!.at(-1)!;
  // A deposit he logged by hand (Zelle, cash) with no invoice is not in paidUpFront: said, so he can take it off on the desk.
  const onPapers = new Set((r.lead.invoices ?? []).flatMap((i) => (i.payments ?? []).map((p) => p.ref)));
  const byHand = handPayments(l.events)
    .filter((e) => !onPapers.has(e.ref!))
    .map((e) => ({ amount: e.amount, how: e.note, at: e.at }));
  return {
    invoice: { ...out(inv), depositOff: inv.paid, left: balance(inv), due: inv.b?.due },
    again: false,
    ...(byHand.length ? { loggedByHandNotTakenOff: byHand } : {}),
    desk: deskLink(id),
  };
}

/** list_money: every quote and invoice on the lead with its state, as the desk's chips work it out. */
export async function moneyOf(c: Ctx, id: string) {
  const l = await leadOf(c, id);
  if ("error" in l) return l;
  const today = ymdPT(c.now);
  return {
    quotes: (l.quotes ?? []).map((q) => ({ no: q.no, date: q.date, total: subtotal(q.lines), state: quoteState(q), invoicedAs: q.invoicedAs, replacedBy: q.replacedBy })),
    invoices: (l.invoices ?? []).map((i) => ({
      no: i.no,
      date: i.date,
      total: subtotal(i.lines),
      depositOff: i.paid,
      paidSince: paidIn(i),
      left: balance(i),
      state: invoiceState(i, today),
    })),
    paidUpFront: paidUpFront(l),
    desk: deskLink(id),
  };
}
