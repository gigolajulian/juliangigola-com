/**
 * What the lead page reads off one lead: contact handles, the one filled
 * button, the booking it can cancel and the money. No React and no DOM:
 * the page turns `primary.mail` into a link (Mail on iOS, Gmail elsewhere).
 */
import { callSheet, fillTemplate, mailable, TEMPLATES, type Template } from "@/lib/leads/lead-crm";
import { ANSWERS_SEP } from "@/lib/booking/call-questions";
import { balance, depositOfLead, isBilled, isSettled, subtotal, usdTrim } from "@/lib/leads/invoice";
import { confirmNeeds, jobOf } from "@/lib/leads/job";
import { sessionIso, shootIso } from "@/lib/leads/shoot-day";
import { agoLong, dateTimeLabel, dayLabel, needsRenewal, nextStep, stageLabel, ymdPT } from "@/lib/leads/lead-desk";
import { dealOf, handPayments, isClosed, isLate, KEEP, lastMail, listStage, NUDGES, outcomeOf, quoteNudge, shootTag, type Lead, type LeadEvent, type LeadSummary } from "@/lib/leads/leads";

/** A mail to write: to, subject, body. */
export type MailParts = [to: string, subject: string, body: string];

export type LeadView = {
  /** The record once loaded, else the list's summary of it. */
  l: Lead | LeadSummary;
  first: string;
  mailOk: boolean;
  ig?: string;
  phone?: string;
  late: boolean;
  step: string | null;
  /** Where the quote's follow-ups are, as `quoteNudge` says. */
  nudgeStep: ReturnType<typeof quoteNudge>;
  /** The one filled button: the nudge or renewal when one is due, the call sheet once booked with a plan. */
  primary: { label: string; win: string; mail: MailParts } | null;
  /** The booking the site made for them, while it stands; `booked` is its id. */
  bookedEvent?: LeadEvent;
  booked?: string;
  /** "Intro call on Nov 4, 3:00 PM", for the cancel and no-show prompts. */
  which: string;
  /** The booking is still to come. */
  ahead: boolean;
  invoiced?: number;
  /** What the open invoices still owe, else the quote less the deposit. */
  owed?: number;
  paidAt?: string;
  /** A gift code paid the whole session: the Deposit row reads "Paid in full by gift". */
  giftFull?: boolean;
};

/** The lead page's facts for `summary`, or `lead` once loaded, at `now`. */
export function leadView(lead: Lead | null, summary: LeadSummary, templates: Template[], now: number): LeadView {
  const l = lead ?? summary;
  const full = lead;
  const first = l.name.split(" ")[0];
  const mailOk = mailable(l.email);
  const ig = full?.ig ?? (l.email.startsWith("ig:") ? l.email.slice(3) : undefined);
  const phone = full?.phone ?? (l.email.startsWith("tel:") ? l.email.slice(4) : undefined);
  const late = isLate(l, now);
  const step = nextStep(l);
  const nudgeStep = quoteNudge(l, now);
  const nudge = templates.find((t) => t.id === `nudge${NUDGES.indexOf(nudgeStep as (typeof NUDGES)[number]) + 1}`);
  const renewTemplate = templates.find((x) => x.id === "renew") ?? TEMPLATES.find((x) => x.id === "renew")!;
  const sheet = full?.plan && sessionIso(l) && listStage(l) === "Confirmed" ? callSheet(full) : null;
  const primary = !mailOk
    ? null
    : needsRenewal(l)
      ? {
          label: "Renew licence",
          win: "Keep the licence",
          mail: [l.email, fillTemplate(renewTemplate.subject, l), fillTemplate(renewTemplate.body, l)] as MailParts,
        }
      : nudge && late
        ? {
            label: `Send ${nudge.name}`,
            win: "Land the booking",
            mail: [l.email, fillTemplate(nudge.subject, l), fillTemplate(nudge.body, l)] as MailParts,
          }
        : sheet
          ? { label: "Send call sheet", win: "Set the day", mail: [sheet.to, sheet.subject, sheet.body] as MailParts }
          : null;

  // The latest booking only; a lead with two live bookings would need a picker.
  const bookedEvent = l.when
    ? [...(full?.events ?? [])].reverse().find((e) => (e.kind === "booking" || e.kind === "call") && e.ref)
    : undefined;
  // A call's line also carries its answers: the prompt names the session alone.
  const which = `${bookedEvent?.note?.split(ANSWERS_SEP)[0] ?? "the booking"} on ${l.when ? dateTimeLabel(l.when) : ""}`;
  const ahead = !!l.when && Date.parse(l.when) > now;

  // One invoice total per client, lines as needed. Once invoiced, the balance is what the open invoices still owe.
  const invoices = (full?.invoices ?? []).filter(isBilled);
  const invoiced = invoices.length ? subtotal(invoices.flatMap((v) => v.lines)) : undefined;
  const owed = invoices.length
    ? invoices.filter((v) => !isSettled(v)).reduce((n, v) => n + balance(v), 0)
    : full?.quote !== undefined
      ? full.quote - (full.deposit ? depositOfLead(full) : 0) - handPayments(full.events).reduce((n, e) => n + (e.amount ?? 0), 0)
      : undefined;
  const paidAt = full?.deposit ? full.events.find((e) => e.kind === "booking")?.at : undefined;

  return {
    l,
    first,
    mailOk,
    ig,
    phone,
    late,
    step,
    nudgeStep,
    primary,
    bookedEvent,
    booked: bookedEvent?.ref,
    which,
    ahead,
    invoiced,
    owed,
    paidAt,
    ...(full?.paidInFull ? { giftFull: true } : {}),
  };
}

/** The most `leadHistory` returns: it goes into a draft prompt. */
const HISTORY_MAX = 600;

/**
 * A few plain lines about a client for the reply desk's drafts: stage, kind of shoot, session day, what was invoiced
 * and owed, whether the gallery is delivered, the last event. From the record only; no address, phone or notes.
 * "" for a lead that has not got past an inquiry, so a stranger is not presented as a client.
 */
export function leadHistory(l: Lead): string {
  const day = (iso: string) => `${dayLabel(iso)}, ${iso.slice(0, 4)}`;
  const invoices = (l.invoices ?? []).filter(isBilled);
  const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const owed = invoices.filter((v) => !isSettled(v)).reduce((n, v) => n + balance(v), 0);
  const shoot = sessionIso(l);
  const facts = [
    shoot && `Session: ${day(shoot)}.`,
    invoices.length && `Invoiced ${money(subtotal(invoices.flatMap((v) => v.lines)))}${owed > 0 ? `, still owed ${money(owed)}` : ", paid in full"}.`,
    (l.stage === "Delivered" || l.events.some((e) => e.kind === "download")) && "Gallery delivered.",
  ].filter(Boolean);
  if (!facts.length && outcomeOf(l) !== "won") return "";
  const last = l.events.at(-1);
  return [`Stage: ${stageLabel(l)}.`, l.kind && `Kind of shoot: ${l.kind.slice(0, 60)}.`, ...facts, last && `Last event: ${last.kind}, ${day(last.at)}.`]
    .filter(Boolean)
    .join("\n")
    .slice(0, HISTORY_MAX);
}

/** When they last wrote, by the form or by mail. Null: they never did. Undefined: not known, because the lead keeps only its
    last events and the whole `log` is not in. */
export function lastWrote(l: Lead, log: LeadEvent[] | null): string | null | undefined {
  const all = [...(log ?? []), ...l.events];
  // Muse's import (`lib/leads/dm-import.ts`) knows a thread's first DM and who wrote its last, not what came between.
  const dm = (e: LeadEvent) => !!e.ref?.startsWith("dm:");
  const words = all.filter((e) => e.kind === "wrote" || e.kind === "inquiry" || dm(e));
  if (words.length) {
    const last = words.reduce((a, b) => (Date.parse(b.at) > Date.parse(a.at) ? b : a));
    return dm(last) && last.kind !== "wrote" ? undefined : last.at;
  }
  // He added them by hand, or they booked or called, or they came by DM: they did get in touch, on a day not known here.
  if (l.dm || all.some((e) => e.kind === "added" || e.kind === "booking" || e.kind === "call")) return undefined;
  // The log only starts at the day it shipped, so a full list may have dropped an older word.
  return log && l.events.length < KEEP ? null : undefined;
}

/** `shootTag`'s own names, as they read after "for". Any other kind is left out. */
const SHOOTS: Record<string, string> = {
  Music: "a music shoot",
  Digitals: "digitals",
  Headshots: "headshots",
  Portraits: "portraits",
  Wedding: "a wedding",
  Editorial: "an editorial",
  Brand: "a brand shoot",
  Event: "an event",
};

/**
 * Where a lead stands, in plain sentences for the top of its page. From the record only, and only what it holds: a missing
 * field is left out, never guessed or said to be missing. For a client back with a new job (`jobOf`), only what the log
 * dates to that job. `log`: the whole activity log, null until it loads.
 */
export function standingOf(l: Lead, now: number, log: LeadEvent[] | null = []): string {
  const { all, from, ours, booked } = jobOf(l, log ?? []);
  // A full list may have dropped the new job's start: until the log is in, the stage is all that is known to be current.
  const unsure = !log && l.events.length >= KEEP;
  /** A fact with no date of its own is this job's when the line that set it is; on a first job it needs no line. */
  const set = (by: (e: LeadEvent) => boolean) => {
    if (!from) return true;
    const e = all.findLast(by);
    return !!e && ours(e.at);
  };
  const day = (iso: string) => {
    const year = ymdPT(Date.parse(iso)).slice(0, 4);
    return `${dayLabel(iso)}${year === ymdPT(now).slice(0, 4) ? "" : `, ${year}`}`;
  };
  const is = (iso: string) => (Date.parse(iso) > now ? "is" : "was");
  const first = l.name.split(" ")[0];
  // A lead with no name goes by its address or handle.
  const who = !first || first.includes("@") ? "They have" : `${first} has`;
  const shoot = SHOOTS[shootTag(l.kind) ?? ""];
  const kind = shoot && !from && !unsure ? `, for ${shoot}` : "";
  const ended = l.outcomeAt ? ` on ${day(l.outcomeAt)}` : "";
  const stage = l.outcome
    ? `${l.outcome === "lost" ? "They" : "You"} said no${l.stage === "Lost" ? "" : ` at ${l.stage}`}${ended}${kind}.`
    : l.stage === "Lost"
      ? `This was lost on ${day(l.stageAt)}${kind}.`
      : l.abandoned
        ? `They left the booking on ${day(l.abandoned.at)}${kind}.`
        : `${who} been at ${l.stage} since ${day(l.stageAt)}${kind}.`;

  if (unsure) return stage;

  const invoices = (l.invoices ?? []).filter((v) => isBilled(v) && ours(v.at));
  const owed = invoices.filter((v) => !isSettled(v)).reduce((n, v) => n + balance(v), 0);
  // The invoice does not say money went back, so a refund since it was made leaves what was paid unsaid.
  const refunded = all.some((e) => e.kind === "refund" && invoices.some((v) => Date.parse(e.at) >= Date.parse(v.at)));
  const paid = owed > 0 ? `, ${usdTrim(owed)} still owed` : refunded ? "" : ", paid in full";
  const sent = l.quotes?.findLast((q) => q.sentAt && !q.replacedBy && ours(q.sentAt));
  const gift = l.paidInFull && set((e) => e.kind === "booking");
  // Its extras are not in the gift: the booking's own line says what they come to (`recordBooking`).
  const extrasDue = /\$\d+ due for the extras/.exec(all.findLast((e) => e.kind === "booking")?.note ?? "")?.[0];
  const shootOn = l.shootOn && ours(shootIso(l.shootOn)) ? shootIso(l.shootOn) : undefined;
  const said = lastMail(l.events);
  return [
    stage,
    listStage(l) === "Lost" && !from && l.lostReason && `Reason: ${l.lostReason}.`,
    // Once there is an invoice, that is the money.
    ...(invoices.length
      ? [`Invoiced ${usdTrim(subtotal(invoices.flatMap((v) => v.lines)))}${paid}.`]
      : [
          l.quote !== undefined && set((e) => e.kind === "quote") && `The quoted price is ${usdTrim(l.quote)}.`,
          sent && `Quote ${sent.no} went out ${day(sent.sentAt!)}.`,
          l.quoteYes && ours(l.quoteYes) && `They said yes on ${day(l.quoteYes)}.`,
          gift
            ? `A gift paid for the session in full.${extrasDue ? ` ${extrasDue}.` : ""}`
            : // A gift no booking on the log places is not this job's deposit either.
              !(l.paidInFull && !all.some((e) => e.kind === "booking")) && !confirmNeeds(l, log ?? []).paid && dealOf(l) !== "collab" && "The deposit is paid.",
        ]),
    // A time nothing on the record booked could be anything: Muse's guess from a DM, or an old import.
    l.when &&
      ours(l.when) &&
      (booked === "call"
        ? `The call ${is(l.when)} on ${day(l.when)}.`
        : booked === "booking" && !shootOn && `The session ${is(l.when)} on ${day(l.when)}.`),
    shootOn && `The shoot ${is(shootOn)} on ${day(shootOn)}.`,
    l.contract === "Signed"
      ? set((e) => e.kind === "contract") && "The contract is signed."
      : l.contract === "Sent" && set((e) => e.kind === "mail" && e.mail?.kind === "contract") && "The contract is sent.",
    !isClosed(l) &&
      l.deliver?.due &&
      set((e) => e.kind === "edit" && e.note === "delivery") &&
      `${l.deliver.count ? `${l.deliver.count} edit${l.deliver.count === 1 ? "" : "s"}` : "The edits"} ${l.deliver.count === 1 ? "is" : "are"} due ${day(`${l.deliver.due}T12:00:00Z`)}.`,
    said && !said.in && `You wrote last, ${agoLong(said.at)}.`,
  ]
    .filter(Boolean)
    .join(" ");
}
