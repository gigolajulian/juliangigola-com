/* ── what a move to Confirmed asks for (lib/flags/leadrules.ts) ───
 * A shoot date and a paid deposit, both for the job at hand: a returning client's last session and its money do
 * not count. The job starts where a closed lead was opened as a new one (`opensJob`), and its money at the latest
 * cancel. Where the log cannot tell, the lead goes through. The desk names what is missing with this and
 * `patchLead` refuses with it, so it reads no store.
 * ─────────────────────────────────────────────────────────────── */
import { newEvents, paidTotal } from "@/lib/leads/activity-log";
import { dealOf, HAND_PAY, isStage, opensJob, replay, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { ALL_RULES, type StageRules } from "@/lib/leads/deal-rules";
import { TZ } from "@/lib/time-zone";

const ms = (iso: string) => Date.parse(iso);
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
const day = (iso: string, less = 0) => dayFmt.format(ms(iso) - less);
/** A deposit can reach the log a moment before the inquiry it came with, even across midnight. */
const GRACE_MS = 10 * 60e3;
/** `note` of a gift bought on the site (`lib/booking/gift-flow.ts`): money for someone's session, not for this lead's job. */
const GIFT = "Gift session";

/** What opened the job at hand on a lead that had closed, or none: its first job, or a log that does not say. */
const jobStart = (all: LeadEvent[]) =>
  all.findLast((e, i) => {
    if (e.kind !== "inquiry" && e.kind !== "stage") return false;
    const was = replay(all.slice(0, i));
    return opensJob({ stage: was.at, outcome: was.outcome }, e.kind, isStage(e.note) ? e.note : undefined);
  });

/** What the site booked and nothing cancelled: the sessions, the kind of the last thing booked, and whether the lead's `when` is a call's (that was one). */
function booked(all: LeadEvent[]) {
  const cancelled = new Set(all.filter((e) => e.kind === "cancel").map((e) => e.ref));
  const stand = all.filter((e) => (e.kind === "booking" || e.kind === "call") && !cancelled.has(`cancel:${e.ref}`));
  // A reschedule moves the booking its ref names, "<booking id>:<start>".
  const last = all.findLast(
    (e) => stand.includes(e) || (e.kind === "reschedule" && stand.some((b) => b.ref && b.ref === e.ref?.split(":")[0])),
  );
  const by = last?.kind === "reschedule" ? stand.find((b) => b.ref === last.ref?.split(":")[0]) : last;
  return { sessions: stand.filter((e) => e.kind === "booking"), kind: by?.kind, call: by?.kind === "call" };
}

/** The whole log and the lead's own events, oldest first. */
const events = (l: Lead, log: LeadEvent[]) => [...log, ...newEvents(log, l.events)].sort((a, b) => ms(a.at) - ms(b.at));

/**
 * The job at hand: the whole log oldest first, the Pacific day a new job opened after one that closed (none on a first
 * job), whether a date is this job's, and what kind of booking still stands.
 */
export function jobOf(l: Lead, log: LeadEvent[] = []) {
  const all = events(l, log);
  // By the Pacific day: money logged by hand carries a day, not an hour.
  const start = jobStart(all);
  const from = start && day(start.at, GRACE_MS);
  return { all, from, ours: (at: string) => !from || day(at) >= from, booked: booked(all).kind };
}

/** A session booked on the site still stands, so the shoot date is that booking's and never one set by hand. */
export function siteBooked(l: Lead, log: LeadEvent[] = [], now = Date.now()): boolean {
  if (!l.when) return false;
  const all = events(l, log);
  const { sessions, call } = booked(all);
  // A call booked after the session took over `when`, so whether that session has passed is not known: this job's stands.
  if (!call) return sessions.length > 0 && ms(l.when) > now;
  const start = jobStart(all);
  return sessions.some((e) => !start || ms(e.at) >= ms(start.at) - GRACE_MS);
}

/** What a move to Confirmed is missing. `log`: the client's whole activity log, since a lead keeps only its last 50 events. */
export function confirmNeeds(l: Lead, log: LeadEvent[] = [], now = Date.now()): { date: boolean; paid: boolean } {
  const { all, from, ours: since } = jobOf(l, log);
  // A cancelled call is not a cancelled job.
  const cancel = all.findLast(
    (e) => e.kind === "cancel" && !all.some((c) => c.kind === "call" && c.ref && e.ref === `cancel:${c.ref}`),
  )?.at;
  const ours = (at: string, ref?: string) =>
    since(at) &&
    // A payment logged for a past day sits at noon UTC (`cleanPayment`), so on the day of a cancel it may be either side of it.
    (!cancel || ms(at) > ms(cancel) || (!!ref?.startsWith(HAND_PAY) && at.endsWith("T12:00:00.000Z") && day(at) === day(cancel)));

  // Money given back counts with the money it gives back, whenever that happens; with no such payment on the log, on its own date.
  const paidFor = (e: LeadEvent, i: number) => {
    if (e.kind === "refund") return all.find((p) => p.kind === "payment" && !!p.ref && `${e.ref}-`.startsWith(`refund-${p.ref}-`));
    if (e.ref?.startsWith("undo:")) return all.find((p) => p.ref === e.ref!.slice(5));
    if (e.kind === "invoice-paid" && (e.amount ?? 0) < 0)
      return all
        .slice(0, i)
        .findLast((p) => p.kind === "invoice-paid" && (p.amount ?? 0) > 0 && p.note?.split(" ")[0] === e.note?.split(" ")[0]);
    return undefined;
  };
  const net = paidTotal(
    all.filter((e, i) => {
      const p = paidFor(e, i) ?? e;
      return p.note !== GIFT && ours(p.at, p.ref);
    }),
  );
  // Invoice money from before the log: what the invoice itself says.
  const billed = l.invoices?.some(
    (v) =>
      (!!v.paidAt && ours(v.paidAt) && !all.some((e) => e.kind === "invoice-paid" && e.note?.startsWith(`${v.no} `))) ||
      v.payments?.some((p) => ours(p.at, p.ref) && !all.some((e) => e.ref === p.ref)),
  );
  // A gift that paid the whole session: this job's when its booking is.
  const last = all.findLast((e) => e.kind === "booking");
  const gift = !!l.paidInFull && (!last || ours(last.at));
  // A call's time is not a shoot date, unless a session of this job stands behind it. Nor is a day already gone by.
  const { sessions, call } = booked(all);
  const site =
    !!l.when && (!from || day(l.when) >= from) && day(l.when) >= dayFmt.format(now) && (!call || sessions.some((e) => ours(e.at)));

  return {
    date: !site && !(l.shootOn && (!from || l.shootOn.slice(0, 10) >= from)),
    paid: !(dealOf(l) === "collab" || net > 0 || billed || gift),
  };
}

/** The same in words: "a shoot date and a paid deposit", or "" when nothing is missing. `asks`: the checks he left on. */
export const needsText = (n: { date: boolean; paid: boolean }, asks: StageRules = ALL_RULES) =>
  [n.date && asks.date && "a shoot date", n.paid && asks.paid && "a paid deposit"].filter(Boolean).join(" and ");
