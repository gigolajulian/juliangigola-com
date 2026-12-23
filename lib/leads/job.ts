/* ── what a move to Confirmed asks for (lib/flags/leadrules.ts) ───
 * A shoot date and a paid deposit, both for the job at hand: a returning client's last session and its money do
 * not count. The job starts at the inquiry that opened it again after the last one was over, and its money at the
 * latest cancel. Where the log cannot tell, the lead goes through. The desk names what is missing with this and
 * `patchLead` refuses with it, so it reads no store.
 * ─────────────────────────────────────────────────────────────── */
import { newEvents, paidTotal } from "@/lib/leads/activity-log";
import { dealOf, HAND_PAY, replay, rank, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { TZ } from "@/lib/time-zone";

const ms = (iso: string) => Date.parse(iso);
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
const day = (iso: string, less = 0) => dayFmt.format(ms(iso) - less);
/** A deposit can reach the log a moment before the inquiry it came with, even across midnight. */
const GRACE_MS = 10 * 60e3;
/** `note` of a gift bought on the site (`lib/booking/gift-flow.ts`): money for someone's session, not for this lead's job. */
const GIFT = "Gift session";

/** The latest inquiry that opened a new job: the shoot before it was done, or that lead was closed. One sent while a job was open did not. */
const jobInquiry = (all: LeadEvent[]) =>
  all.findLast((e, i) => {
    if (e.kind !== "inquiry") return false;
    const before = replay(all.slice(0, i));
    return !!before.outcome || (!!before.at && rank(before.at) > rank("Confirmed"));
  });

/** What a move to Confirmed is missing. `log`: the client's whole activity log, since a lead keeps only its last 50 events. */
export function confirmNeeds(l: Lead, log: LeadEvent[] = []): { date: boolean; paid: boolean } {
  const all = [...log, ...newEvents(log, l.events)].sort((a, b) => ms(a.at) - ms(b.at));
  // By the Pacific day: money logged by hand carries a day, not an hour.
  const asked = jobInquiry(all);
  const from = asked && day(asked.at, GRACE_MS);
  // A cancelled call is not a cancelled job.
  const cancel = all.findLast(
    (e) => e.kind === "cancel" && !all.some((c) => c.kind === "call" && c.ref && e.ref === `cancel:${c.ref}`),
  )?.at;
  const ours = (at: string, ref?: string) =>
    (!from || day(at) >= from) &&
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
  const booked = all.findLast((e) => e.kind === "booking");
  const gift = !!l.paidInFull && (!booked || ours(booked.at));

  return {
    date: !l.when || (!!from && day(l.when) < from),
    paid: !(dealOf(l) === "collab" || net > 0 || billed || gift),
  };
}

/** The same in words: "a shoot date and a paid deposit", or "" when nothing is missing. */
export const needsText = (n: { date: boolean; paid: boolean }) =>
  [n.date && "a shoot date", n.paid && "a paid deposit"].filter(Boolean).join(" and ");
