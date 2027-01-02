/* ── a lead changed by hand ───────────────────────────────────────
 * The lead desk's PATCH on one lead (`app/api/leads/route.ts` hands its plain `id`
 * here, and `mergeFrom` is a plain id too): every field checked, every 404 decided before anything is written,
 * then folded onto the record and its log. The route turns the answer into a Response.
 * ─────────────────────────────────────────────────────────────── */
import type { InboxKV as KV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";
import {
  applyLeadEvent,
  HAND_PAY,
  handPayments,
  isPaper,
  isDeal,
  isOutcome,
  isStage,
  PAY_METHODS,
  rank,
  REMIND_MAX,
  type ClaudeUndo,
  withJob,
  type Lead,
  type LeadEvent,
  type LeadPatch,
  type Paper,
  type Task,
  type Stage,
} from "@/lib/leads/leads";
import { cancelInvoice, editPaper, makePaper, setPrice, type Cancel, type Make } from "@/lib/leads/paper";
import { buryLead, hasPerson, linkPeople, openLead, personKey, UNOPENABLE, writeLead } from "@/lib/leads/lead-store";
import { adoptLog, readLog } from "@/lib/leads/activity-log";
import { confirmNeeds, jobOf, needsText, siteBooked } from "@/lib/leads/job";
import { ALL_RULES, readStageRules, yesAsked } from "@/lib/leads/deal-rules";
import { isShootOn } from "@/lib/leads/shoot-day";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import { cleanPeople, cleanPlan, cleanTasks, merge } from "@/lib/leads/lead-crm";
import {
  balance,
  cleanInvoice,
  cleanQuote,
  depositOfLead,
  invoiceCountKey,
  invoiceNo,
  invoicesTaken,
  isQuote,
  quoteCountKey,
  quoteNo,
  quotesTaken,
  takenBy,
  usd,
  type InvoiceLine,
} from "@/lib/leads/invoice";
import { TZ } from "@/lib/time-zone";
import { logged } from "@/lib/utils";
import type { Refused } from "@/lib/http";

/** A hand payment checked: whole dollars and cents over 0, a day not in the future, a known method, an optional reference. */
export function cleanPayment(
  p: NonNullable<LeadPatch["payment"]>,
): { amount: number; at: string; note: string; invoice?: string } | { undo: string } | { error: string } {
  if (typeof p !== "object" || p === null) return { error: "Bad payment." };
  if (p.undo !== undefined) return typeof p.undo === "string" && p.undo.startsWith(HAND_PAY) ? { undo: p.undo } : { error: "Bad payment." };
  const amount = typeof p.amount === "number" ? Math.round(p.amount * 100) / 100 : NaN;
  if (!(amount > 0 && amount < 1e6)) return { error: "Bad amount." };
  if (typeof p.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.date) || isNaN(Date.parse(p.date))) return { error: "Bad date." };
  // Noon UTC keeps the day the same in Pacific time; a payment can be logged late, never ahead.
  const noon = `${p.date}T12:00:00.000Z`;
  if (Date.parse(noon) > Date.now() + 864e5) return { error: "That day has not come yet." };
  // Logged for today (Pacific): the time it was logged, so it sorts after what happened earlier today, as "Added by hand" (QA, 2026-12-04).
  const now = new Date();
  const at = p.date === new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now) ? now.toISOString() : noon;
  if (!(PAY_METHODS as readonly unknown[]).includes(p.method)) return { error: "Pick how it was paid." };
  const ref =
    typeof p.ref === "string"
      ? p.ref
          .replace(/[\x00-\x1f\x7f]+/g, " ")
          .trim()
          .slice(0, 40)
      : "";
  // Against one of the lead's invoices: a row on it too, which `patchLead` checks is there.
  if (p.invoice !== undefined && !(typeof p.invoice === "string" && /^\d{4,6}(-\d{1,2})?$/.test(p.invoice)))
    return { error: "No such invoice." };
  return { amount, at, note: ref ? `${p.method}, ${ref}` : p.method!, ...(p.invoice ? { invoice: p.invoice } : {}) };
}

/** The 409 a stale tab gets; the desk reloads the lead and shows these words. */
export const STALE = "This lead changed on another screen. It's reloaded: try that again.";

/** The fields a Claude change may touch, kept before and after on its last line so `undo_last` can put them back. */
export const UNDO_KEYS = ["stage", "stageAt", "outcome", "outcomeAt", "shootOn", "quoteYes", "job", "deposit", "paidInFull", "remind", "flags", "abandoned"] as const;

/**
 * A change made by Claude through the connector (`lib/leads/claude-acts.ts`), never read from the request body:
 * every line it logs says so, the last carries what it changed (`ClaudeUndo`), and a change that logs no line of its
 * own (a note, a task) logs `line`.
 */
export type ByClaude = { line?: string; note?: string; task?: Task };

/** The changed lead, or why not and with which status. */
export type PatchResult = { lead: Lead } | Refused;
const refuse = (error: string, status: number): Refused => ({ error, status });

/**
 * The checks that need no store: each field the patch carries is well formed, or the 400 (or 404) the desk shows.
 * Returns the cleaned payment, invoice and quote `patchLead` folds on.
 */
export function cleanPatch(given: Record<string, unknown>):
  | {
      pay?: Exclude<ReturnType<typeof cleanPayment>, { error: string }>;
      stage?: Stage;
      contract?: Paper;
      release?: Paper;
      bill?: Exclude<ReturnType<typeof cleanInvoice>, { error: string }>;
      quoted?: Exclude<ReturnType<typeof cleanQuote>, { error: string }>;
      edited?: { no: string; page: Exclude<ReturnType<typeof cleanQuote>, { error: string }> };
      cancel?: { no: string; what: Cancel };
    }
  | Refused {
  const { stage, snoozeUntil, remind, quote, invoice, licence, contract, release, deliver, payment, deposit, quoteDoc, quoteToInvoice, paperEdit, invoiceCancel } =
    given as LeadPatch; // the types are only claimed here: every line below checks one
  const pay = payment === undefined ? undefined : cleanPayment(payment);
  if (pay && "error" in pay) return refuse(pay.error, 400);
  if ((contract !== undefined && !isPaper(contract)) || (release !== undefined && !isPaper(release))) return refuse("Unknown status.", 400);
  const bill = invoice === undefined ? undefined : cleanInvoice(invoice);
  if (bill && "error" in bill) return refuse(bill.error, 400);
  const quoted = quoteDoc === undefined ? undefined : cleanQuote(quoteDoc);
  if (quoted && "error" in quoted) return refuse(quoted.error, 400);
  let edited: { no: string; page: Exclude<ReturnType<typeof cleanQuote>, { error: string }> } | undefined;
  if (paperEdit !== undefined) {
    const no = paperEdit && typeof paperEdit.no === "string" ? paperEdit.no : "";
    if (!no) return refuse("Which quote or invoice?", 400);
    // Its number is its own: one typed beside the page is not read.
    const page = isQuote({ no }) ? cleanQuote(paperEdit.page) : cleanInvoice({ ...(paperEdit.page as object), no: undefined });
    if ("error" in page) return refuse(page.error, 400);
    if (bill || quoted || quoteToInvoice) return refuse("One quote or invoice at a time.", 400);
    edited = { no, page };
  }
  if (invoiceCancel !== undefined && !(invoiceCancel && typeof invoiceCancel.no === "string" && ["cancel", "restore", "told"].includes(invoiceCancel.what)))
    return refuse("Which invoice?", 400);
  if (quoteToInvoice !== undefined && typeof quoteToInvoice !== "string") return refuse("No such quote.", 404);
  // Both take the month's next invoice number: one per patch.
  if (bill && quoteToInvoice) return refuse("One invoice at a time.", 400);
  if (remind && (typeof remind.at !== "string" || isNaN(Date.parse(remind.at)))) return refuse("Bad time.", 400);
  if (quote !== undefined && quote !== null && !(typeof quote === "number" && quote >= 0 && quote < 1e7)) return refuse("Bad amount.", 400);
  if (licence && !(typeof licence.end === "string" && /^\d{4}-\d{2}-\d{2}$/.test(licence.end) && !isNaN(Date.parse(licence.end))))
    return refuse("Bad date.", 400);
  if (stage !== undefined && !isStage(stage)) return refuse("Unknown stage.", 400);
  if (LEAD_RULES && given.outcome !== undefined && given.outcome !== null && !isOutcome(given.outcome)) return refuse("Unknown outcome.", 400);
  if (yesAsked() && given.quoteYes !== undefined && typeof given.quoteYes !== "boolean") return refuse("Yes or no.", 400);
  // A shoot date by hand is taken with the lead rules off too (Julian, 2027-01-01); only the desk's date control waits on the flag.
  if (given.shootOn !== undefined && given.shootOn !== null && !isShootOn(given.shootOn)) return refuse("Bad date.", 400);
  if (given.deal !== undefined && !isDeal(given.deal)) return refuse("Unknown deal.", 400);
  // Only a Stripe dashboard payment link: the lead page opens it as the deposit's "Stripe" button.
  if (
    deposit !== undefined &&
    !(typeof deposit === "string" && /^https:\/\/dashboard\.stripe\.com\/(test\/)?payments\/pi_[A-Za-z0-9]{8,64}$/.test(deposit))
  )
    return refuse("Bad deposit link.", 400);
  if (
    deliver &&
    ((deliver.due !== undefined &&
      !(typeof deliver.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(deliver.due) && !isNaN(Date.parse(deliver.due)))) ||
      (deliver.count !== undefined && !(Number.isInteger(deliver.count) && deliver.count! >= 0 && deliver.count! < 10000)))
  )
    return refuse("Bad delivery.", 400);
  if (snoozeUntil !== undefined && (typeof snoozeUntil !== "string" || (snoozeUntil !== "" && isNaN(Date.parse(snoozeUntil)))))
    return refuse("Bad time.", 400);
  return {
    pay,
    bill,
    quoted,
    stage,
    contract,
    release,
    edited,
    cancel: invoiceCancel && { no: invoiceCancel.no, what: invoiceCancel.what },
  };
}

/**
 * A lead changed by hand: its stage, a snooze (an ISO time, or "" to wake
 * it), opened (`seen`) or marked unread (`seen: false`). Stage and snooze go through `applyLeadEvent`, so they land
 * on the timeline like everything else.
 */
/** `by`: from outside the desk, not from a PATCH body. `by: "claude"` marks the papers it makes; `extra`, lines already checked
    (`checkLines`), goes on top of a quote made an invoice. `deposit`: what books the date on a new quote, when the caller knows it.
    `act`: a lead action by Claude (`lib/leads/claude-acts.ts`), logged with what undo_last needs. */
export type PatchBy = { by?: "claude"; extra?: InvoiceLine[]; deposit?: number; act?: ByClaude };
export async function patchLead(inbox: KV, seal: Sealer, given: Record<string, unknown>, own: PatchBy = {}): Promise<PatchResult> {
  const claude = own.act;
  const {
    id,
    snoozeUntil,
    ifNoReply,
    seen,
    archive,
    trash,
    notes,
    remind,
    details,
    quote,
    quoteYes,
    shootOn,
    outcome,
    lostReason,
    deal,
    mergeFrom,
    licence,
    invoicePaid,
    deliver,
    deposit,
    people,
    plan,
    tasks,
    quoteToInvoice,
  } = given as LeadPatch & { id: string };
  const clean = cleanPatch(given);
  if ("error" in clean) return clean;
  const { pay, bill, quoted, contract, release, edited, cancel } = clean;
  // Under the rules a move to Lost (the desktop app's menu, the 0 key) is "they said no": the stage stays where it stalled.
  // With the rules off an outcome is only taken off: a stored one can still be opened again.
  const ends = !LEAD_RULES ? (outcome === null ? null : undefined) : outcome === undefined && clean.stage === "Lost" ? "lost" : outcome;
  const stage = LEAD_RULES && clean.stage === "Lost" ? undefined : clean.stage;
  const opened = await openLead(inbox, seal, id);
  if (opened === undefined) return refuse(UNOPENABLE, 500);
  if (!opened) return refuse("Gone.", 404);
  // A tab that read an older copy (a webhook, Gmail or the other screen wrote since) is told so, not let write it back.
  // No rev sent (a script, a tab from before this check): it goes through as before.
  const rev = (given as { rev?: unknown }).rev;
  if (typeof rev === "number" && rev !== (opened.rev ?? 0)) return refuse(STALE, 409);
  // People are checked once, against the store: an address with a lead of its own, or on another lead, would split
  // their mail, and Merge is the way to join them.
  const list = people === undefined ? undefined : cleanPeople(people, opened.email);
  if (list && "error" in list) return refuse(list.error, 400);
  for (const p of list ?? []) {
    const own = await seal.id(p.email);
    const theirs = own !== id ? await openLead(inbox, seal, own) : null;
    if (theirs === undefined) return refuse(UNOPENABLE, 500);
    if (theirs) return refuse(`${p.email} has a lead of their own. Merge it into this one instead.`, 409);
    const to = await inbox.get(personKey(own));
    const there = to && to !== id ? await openLead(inbox, seal, to) : null;
    if (there === undefined) return refuse(UNOPENABLE, 500);
    if (there && hasPerson(there, p.email)) return refuse(`${p.email} is already on another lead.`, 409);
  }
  // Every 404 is decided before anything is written: a patch that fails must not use up an invoice number.
  const mergeId = typeof mergeFrom === "string" && mergeFrom && mergeFrom !== id ? mergeFrom : undefined;
  const other = mergeId ? await openLead(inbox, seal, mergeId) : null;
  if (other === undefined) return refuse(UNOPENABLE, 500);
  if (mergeId && !other) return refuse("Gone.", 404);
  // A pay link names its lead: folding that lead away would break a link the client may still pay.
  if (other?.asks?.some((a) => !a.paidAt && !a.canceledAt && a.until >= new Date().toLocaleDateString("en-CA", { timeZone: TZ })))
    return refuse("That lead has a deposit link open. Take it back first, or merge the other way.", 409);
  const paidNo = invoicePaid && typeof invoicePaid.no === "string" ? invoicePaid.no : undefined;
  // A quote made an invoice is dated today, Pacific, and due in 7 days, as one from the sheet is (Julian, 2026-12-04: all 7 days).
  const today = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
  const billDate = bill ? bill.date : quoteToInvoice ? today : undefined;
  const billN = billDate ? await invoicesTaken(inbox, billDate) : 0;
  // His own number when he typed one, else the month's next.
  const billNo = billDate ? ((bill && bill.no) ?? invoiceNo(billDate, billN)) : undefined;
  const quoteN = quoted ? await quotesTaken(inbox, quoted.date) : 0;
  const madeQuoteNo = quoted ? quoteNo(quoted.date, quoteN) : undefined;
  // A log that will not open falls back to the lead's own last events.
  const log = (LEAD_RULES && stage === "Confirmed") || shootOn || quoted || quoteToInvoice || edited || deposit ? ((await readLog(inbox, seal, id).catch(logged("lead rules: log", id))) ?? []) : [];
  const asks = LEAD_RULES && stage === "Confirmed" ? await readStageRules(inbox) : ALL_RULES;
  const at = new Date().toISOString();
  const payRef = `${HAND_PAY}${crypto.randomUUID().slice(0, 8)}`;
  const claudeRef = `claude:${crypto.randomUUID().slice(0, 8)}`;
  const cut = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);

  /**
   * The patch folded onto `base`, with no await: everything slow (the checks above) happens before, so it can
   * run again on a fresh read right before the write.
   */
  const fold = (read: Lead): { lead: Lead; from: Lead } | Refused => {
    // The line that opened this job may be on the whole log only.
    const base = log.length ? withJob(read, jobOf(read, log).all) : read;
    let lead = base;
    if (list) {
      lead = {
        ...lead,
        people: list.length ? list : undefined,
        events: [...lead.events, { at, kind: "edit" as const, note: "people" }].slice(-50),
      };
    }
    // The shoot plan and tasks (`cleanPlan`, `cleanTasks`): whole replacements, checked against the people as they now stand.
    if (plan !== undefined) {
      const p = cleanPlan(plan, lead.people);
      if (p && "error" in p) return refuse(p.error, 400);
      lead = { ...lead, plan: p ?? undefined };
    }
    if (tasks !== undefined) {
      const t = cleanTasks(tasks, lead.tasks, lead.people);
      if ("error" in t) return refuse(t.error, 400);
      lead = { ...lead, tasks: t.tasks.length ? t.tasks : undefined, events: [...lead.events, ...t.events].slice(-50) };
    }
    const nos = [...(lead.invoices ?? []), ...(other?.invoices ?? [])].map((v) => v.no);
    if (paidNo && !nos.includes(paidNo) && paidNo !== billNo) return refuse("No such invoice.", 404);
    // What the log compares against: events already logged (this lead's, and a merged record's) are not logged again.
    let from: Lead = base;
    if (stage) lead = applyLeadEvent(lead, lead.email, { event: { at, kind: "stage", note: stage }, stage });
    if (ends !== undefined && (ends ?? undefined) !== lead.outcome)
      lead = applyLeadEvent(lead, lead.email, { event: { at, kind: "outcome", note: ends ?? "" }, outcome: ends ?? undefined });
    if (contract || release) lead = { ...lead, ...(contract ? { contract } : {}), ...(release ? { release } : {}) };
    if (snoozeUntil !== undefined)
      lead = applyLeadEvent(lead, lead.email, { event: { at, kind: "snooze", note: snoozeUntil || "woken" }, snoozeUntil, ifNoReply: (LEAD_RULES && ifNoReply === true) || undefined });
    if (typeof archive === "boolean")
      lead = applyLeadEvent(lead, lead.email, { event: { at, kind: "archive", note: archive ? "in" : "out" }, on: archive });
    if (typeof trash === "boolean")
      lead = applyLeadEvent(lead, lead.email, { event: { at, kind: "trash", note: trash ? "in" : "out" }, on: trash });
    // Opened (true), or marked unread again by hand (false).
    if (typeof seen === "boolean") lead = { ...lead, unread: !seen };
    // His own words and numbers (`lib/leads/lead-crm.ts`).
    if (typeof notes === "string") lead = { ...lead, notes: cut(notes, 5000) };
    if (remind !== undefined) {
      const r = remind ? { at: new Date(remind.at!).toISOString(), text: cut(remind.text, REMIND_MAX) ?? "" } : undefined;
      lead = { ...lead, remind: r, events: [...lead.events, { at, kind: "remind" as const, note: r ? r.at : "" }].slice(-50) };
    }
    if (details) {
      const d = {
        name: cut(details.name, 80) ?? lead.name,
        phone: cut(details.phone, 40),
        ig: cut(details.ig, 31)?.replace(/^@?/, "@"),
        company: cut(details.company, 80),
        source: cut(details.source, 40),
        kind: cut(details.kind, 40)?.toLowerCase() ?? lead.kind,
      };
      lead = { ...lead, ...d, events: [...lead.events, { at, kind: "edit" as const }].slice(-50) };
    }
    // Beside a new quote it is that quote's price, set as the quote is made.
    if (quote !== undefined && !quoted) lead = setPrice(lead, quote, at);
    if (shootOn !== undefined && (shootOn ?? undefined) !== lead.shootOn) {
      if (shootOn && siteBooked(lead, log)) return refuse("They booked on the site, so the shoot date is that booking's.", 409);
      const note = shootOn ? `shoot date ${shootOn}` : "shoot date cleared";
      lead = { ...lead, shootOn: shootOn ?? undefined, events: [...lead.events, { at, kind: "edit" as const, note }].slice(-50) };
    }
    if (isDeal(deal)) lead = { ...lead, deal, dealSet: true };
    if (typeof lostReason === "string") lead = { ...lead, lostReason: cut(lostReason, 80) };
    if (deposit) {
      // The deposit it stands for as of now: the quote's, else the session's.
      const usd = depositOfLead({ ...lead, deposit: undefined });
      lead = { ...lead, deposit, events: [...lead.events, { at, kind: "edit" as const, note: "deposit link", deposit: usd }].slice(-50) };
    }
    if (licence !== undefined) lead = { ...lead, licence: licence ? { use: cut(licence.use, 80) ?? "", end: licence.end! } : undefined };
    if (deliver !== undefined) {
      const d =
        deliver && (deliver.due || deliver.count) ? { due: deliver.due || undefined, count: deliver.count || undefined } : undefined;
      lead = { ...lead, deliver: d, events: [...lead.events, { at, kind: "edit" as const, note: "delivery" }].slice(-50) };
    }
    // Another record of the same person folded into this one; the other goes for good, once this one is written.
    if (mergeId && other) {
      lead = merge(lead, other, at);
      from = { ...from, events: [...from.events, ...other.events] };
    }
    // An invoice takes the month's next number (1126, then 1126-2), a quote its own series (Q1126, then Q1126-2).
    const makes: Make[] = [
      ...(bill ? [{ invoice: bill, no: billNo!, at, by: own.by }] : []),
      ...(quoted ? [{ quote: quoted, price: quote, no: madeQuoteNo!, at, ours: jobOf(lead, log).ours, by: own.by, deposit: own.deposit }] : []),
      ...(quoteToInvoice ? [{ from: quoteToInvoice, date: billDate!, no: billNo!, at, extra: own.extra, by: own.by }] : []),
    ];
    for (const m of makes) {
      const made = makePaper(lead, m);
      if ("error" in made) return made;
      lead = made;
    }
    if (edited) {
      const done = editPaper(lead, edited.no, edited.page, at);
      if ("error" in done) return done;
      lead = done;
    }
    if (cancel) {
      const done = cancelInvoice(lead, cancel.no, cancel.what, at);
      if ("error" in done) return done;
      lead = done;
    }
    // They said yes to the quote, or he takes that back; a second tap keeps the first day. After the quote itself, which clears it.
    if (yesAsked() && typeof quoteYes === "boolean" && quoteYes !== !!lead.quoteYes)
      lead = {
        ...lead,
        quoteYes: quoteYes ? at : undefined,
        events: [...lead.events, { at, kind: "quote-yes" as const, note: quoteYes ? "yes" : "undone" }].slice(-50),
      };
    // Settled by hand (cash, Zelle), or opened again.
    if (invoicePaid && typeof invoicePaid.no === "string") {
      const inv = lead.invoices?.find((v) => v.no === invoicePaid.no);
      if (!inv) return refuse("No such invoice.", 404);
      if (inv.canceledAt) return refuse(`Invoice ${inv.no} is canceled. Restore it first.`, 409);
      // A second tap (or a retry) on an invoice already in that state changes nothing: no double count in paid total.
      if (!!inv.paidAt !== !!invoicePaid.paid) {
        // What his last hand mark on this invoice added, if that mark is still standing.
        const handPaid = [...lead.events].reverse().find((e) => e.kind === "invoice-paid" && e.note?.startsWith(`${inv.no} `))?.amount;
        const lastAdded = handPaid !== undefined && handPaid > 0 ? handPaid : undefined;
        lead = {
          ...lead,
          invoices: lead.invoices!.map((v) =>
            v === inv ? { ...v, paidAt: invoicePaid.paid ? at : undefined, unpaid: invoicePaid.paid ? undefined : true } : v,
          ),
          // Cash or Zelle is money too: the amount counts in paid total. An unmark takes off only what a hand mark added
          // (an old invoice counted as paid, or one a Stripe payment settled, was never added here).
          events: [
            ...lead.events,
            {
              at,
              kind: "invoice-paid" as const,
              note: `${inv.no} ${invoicePaid.paid ? `paid, ${usd(balance(inv))}` : "unpaid again"}`,
              amount: invoicePaid.paid ? balance(inv) : lastAdded !== undefined ? -lastAdded : undefined,
            },
          ].slice(-50),
        };
      }
    }
    // Money in with no desk invoice: a payment line paid total counts. An undo is a negative line, as an invoice unmark is.
    if (pay && "undo" in pay) {
      const was = handPayments(lead.events).find((e) => e.ref === pay.undo);
      if (!was) return refuse("No such payment.", 404);
      lead = {
        ...lead,
        // Its row comes off the invoice it was logged against, if any: that invoice is open again.
        invoices: lead.invoices?.map((v) =>
          v.payments?.some((p) => p.ref === pay.undo) ? { ...v, payments: v.payments.filter((p) => p.ref !== pay.undo) } : v,
        ),
        events: [
          ...lead.events,
          { at, kind: "payment" as const, amount: -(was.amount ?? 0), ref: `undo:${was.ref}`, note: `Undone: ${was.note ?? ""}`.trim() },
        ].slice(-50),
      };
    } else if (pay) {
      // Against an invoice: one row on it, the same money as the one payment line (paid total counts the line, never the row).
      const inv = pay.invoice ? lead.invoices?.find((v) => v.no === pay.invoice) : undefined;
      if (pay.invoice && !inv) return refuse("No such invoice.", 404);
      if (inv?.canceledAt) return refuse(`Invoice ${inv.no} is canceled. Restore it first.`, 409);
      if (inv)
        lead = {
          ...lead,
          invoices: lead.invoices!.map((v) =>
            v === inv ? { ...v, payments: [...(v.payments ?? []), { at: pay.at, amount: pay.amount, how: pay.note, ref: payRef }] } : v,
          ),
        };
      lead = {
        ...lead,
        events: [
          ...lead.events,
          {
            at: pay.at,
            kind: "payment" as const,
            amount: pay.amount,
            ref: payRef,
            note: inv ? `${pay.note}, invoice ${inv.no}` : pay.note,
          },
        ].slice(-50),
      };
    }
    // Last, so a payment in the same patch counts. Coming back to Confirmed from Shot or later is a correction and goes through.
    if (LEAD_RULES && stage === "Confirmed" && (base.stage === "Lost" || rank(base.stage) < rank("Confirmed"))) {
      const gap = needsText(confirmNeeds(lead, log), asks);
      if (gap) return refuse(`Confirmed needs ${gap}.`, 409);
    }
    for (const v of lead.invoices ?? []) if (v.payments && !v.payments.length) delete v.payments;
    for (const k of Object.keys(lead) as (keyof Lead)[]) if (lead[k] === undefined) delete lead[k];
    if (claude) lead = byClaude(base, lead, claude, claudeRef, at);
    return { lead, from };
  };

  // Folded once on the copy read above, so a patch that cannot apply is refused before anything is written.
  const first = fold(opened);
  if ("error" in first) return first;
  // Read again right before the write and fold onto that: what came in since the first read (a Stripe payment,
  // a Gmail reply, a booking) stays. The gap left is one fold, a few milliseconds.
  // shortcut: KV has no compare-and-set, and a read in another region can lag a write by up to a minute;
  // a Durable Object per lead closes that last gap.
  const latest = await openLead(inbox, seal, id);
  if (latest === undefined) return refuse(UNOPENABLE, 500);
  if (!latest) return refuse("Gone.", 404);
  // Claude's notes and tasks are his list with one more: folded onto a newer copy they would put back what he changed since.
  const same = (latest.rev ?? 0) === (opened.rev ?? 0);
  if (!same && claude) return refuse(STALE, 409);
  const done = same ? first : fold(latest);
  if ("error" in done) return done;
  const lead = await writeLead(inbox, seal, id, done.lead, done.from);
  // A typed number is his own: it moves the month's count only when it is in the month's own format, so the next made one never repeats it.
  // shortcut: read then write the count is not atomic; one person makes these by hand, a Durable Object if that changes.
  if (billDate) {
    const count = bill?.no ? Math.max(billN, takenBy(bill.no, billDate)) : billN + 1;
    if (count !== billN) await inbox.put(invoiceCountKey(billDate), String(count));
  }
  if (quoted) await inbox.put(quoteCountKey(quoted.date), String(quoteN + 1));
  // Their mail finds this lead from now on; a merged record's people now point here too.
  if (people !== undefined || mergeId) await linkPeople(inbox, seal, id, lead.people, mergeId ? undefined : latest.people);
  if (mergeId) {
    await adoptLog(inbox, seal, id, mergeId, lead).catch(logged("activity log merge"));
    // No seal: adoptLog above already moved the old log here.
    await buryLead(inbox, undefined, mergeId);
  }
  return { lead };
}

/** Claude's lines: each one this change logged says Claude, the last keeps what it changed. Pure. */
function byClaude(base: Lead, lead: Lead, c: ByClaude, ref: string, at: string): Lead {
  const had = new Set(base.events);
  let events: LeadEvent[] = lead.events.map((e) => (had.has(e) ? e : { ...e, by: "claude" as const, ref: e.ref ?? ref }));
  if (c.line && events.every((e) => had.has(e))) events = [...events, { at, kind: "edit" as const, note: c.line, by: "claude" as const, ref }].slice(-50);
  const last = events.length - 1;
  if (last < 0 || had.has(events[last])) return lead; // nothing changed: nothing to undo
  const was: Partial<Lead> = {};
  const now: Partial<Lead> = {};
  for (const k of UNDO_KEYS)
    if (JSON.stringify(base[k]) !== JSON.stringify(lead[k])) Object.assign(was, { [k]: base[k] ?? null }), Object.assign(now, { [k]: lead[k] ?? null });
  const undo: ClaudeUndo = { was, now, ...(c.note ? { note: c.note } : {}), ...(c.task ? { task: c.task } : {}) };
  events[last] = { ...events[last], undo };
  return { ...lead, events };
}
