import { readLog } from "@/lib/leads/activity-log";
import { findLead } from "@/lib/leads/lead-store";
import { ANSWERS_SEP } from "@/lib/booking/call-questions";
import { WON, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { jobOf } from "@/lib/leads/job";
import { sessionWord, siteRateOf } from "@/lib/leads/rates";
import type { Sealer } from "@/lib/seal";
import { SESSIONS } from "@/lib/booking/catalog";
import { photoCount } from "@/lib/proofs/extra-photo";
import { DEFAULTS } from "@/lib/proofs/proof-model";
import { logged } from "@/lib/utils";

/* ── what a new gallery includes and charges ──────────────────────
 * Extra photos are $25 and a gallery includes what its booking promised: Portraits 15, Headshots 3, Model test 5,
 * Graduation 25, any other 10 (Julian, 2026-12-28). A client who booked before keeps what they had: $15, and 20 for
 * Portraits, 10 for the rest. A booking on the site from then on puts its `total` on its lead event
 * (`recordBooking`), so one without it is an earlier one. Where the records do not say, the client gets the kinder reading.
 * A number Julian types wins over all of this (`desk-api.ts`). Server only.
 * ─────────────────────────────────────────────────────────────── */

export const EARLIER_PRICE = 15;
export const EARLIER_PORTRAITS = 20;
/** A client booked by hand has no site booking to read: their first payment or yes before this day counts as an earlier one. */
export const BY_HAND_BEFORE = "2026-12-30T08:00:00Z";

/** Digitals have no count of their own, so one booked with Portraits promises just the portraits' (its event says it). */
const counted = (kind: string | undefined, booked: LeadEvent[]) =>
  siteRateOf(kind)?.id === "studio-digitals" && booked.length > 0 && booked.every((e) => e.photos) ? 0 : promised(kind);
const promised = (kind?: string) =>
  photoCount(Object.values(SESSIONS).find((s) => sessionWord(s.slug) === sessionWord(kind))?.includes) ?? DEFAULTS.included;

export type Terms = { included: number; price: number };

/** What the site booked and nobody cancelled. */
function bookings(lead: Lead, log: LeadEvent[]) {
  // The lead keeps its last 50 events and the log all of them: the same booking twice changes nothing here.
  const all = [...log, ...lead.events];
  const cancelled = new Set(all.filter((e) => e.kind === "cancel").map((e) => e.ref));
  return { all, booked: all.filter((e) => e.kind === "booking" && !cancelled.has(`cancel:${e.ref}`)) };
}
/** A client from before the terms changed keeps the old ones, in their gallery and in their contract (`app/api/contract`). */
export function isEarlier(lead: Lead, log: LeadEvent[]): boolean {
  const { all, booked } = bookings(lead, log);
  const early = (at: string) => at < BY_HAND_BEFORE;
  const byHand =
    (WON.includes(lead.stage) && early(lead.stageAt)) ||
    (!!(lead.deposit ?? lead.job?.was) && early(lead.firstAt)) ||
    all.some((e) => early(e.at) && (e.kind === "payment" || (e.kind === "stage" && (WON as readonly unknown[]).includes(e.note))));
  return booked.length ? booked.some((e) => e.total == null) : byHand;
}

/** The lead with only the job at hand: an earlier job's bookings and money say nothing of its terms. `from`: the day it opened,
    unset on a first job. */
export function thisJob(lead: Lead, log: LeadEvent[]) {
  const { all, from, ours } = jobOf(lead, log);
  return { all, from, job: { ...lead, events: all.filter((e) => ours(e.at)), ...(from ? { firstAt: from } : {}) } };
}

export function termsOf(lead: Lead, log: LeadEvent[]): Terms {
  const { booked } = bookings(lead, log);
  const earlier = isEarlier(lead, log);
  // What each new booking promised. One from before `photos` was stored names its session first in its note, and never counts under 10.
  const said = booked.flatMap(
    (e) => e.photos ?? (e.total == null ? [] : Math.max(DEFAULTS.included, promised(e.note?.split(ANSWERS_SEP)[0]))),
  );
  // An earlier client, or no booking to read at all: 20 for Portraits, never a charge for a photo they were promised.
  const kind = sessionWord(lead.kind) === "portrait" ? EARLIER_PORTRAITS : DEFAULTS.included;
  // One who is new and booked by hand has today's contract too: "25 or more" for Graduation.
  const floor = earlier ? kind : booked.length ? counted(lead.kind, booked) : Math.max(kind, promised(lead.kind));
  // An earlier client back for a new job has that job's contract.
  const { from, job } = thisJob(lead, log);
  if (from && !isEarlier(job, [])) said.push(counted(lead.kind, bookings(job, []).booked));
  // The most of it all: nothing here says which shoot the gallery is of.
  return { price: earlier ? EARLIER_PRICE : DEFAULTS.price, included: Math.max(floor, ...said) };
}

/** The terms of a new gallery for `email`. Leads that cannot be read price it as an earlier client's. */
export async function termsFor(kv: Parameters<typeof findLead>[0], s: Sealer, email?: string): Promise<Terms> {
  if (!email) return { included: DEFAULTS.included, price: DEFAULTS.price };
  try {
    const { id, lead } = await findLead(kv, s, email);
    return lead ? termsOf(lead, await readLog(kv, s, id)) : { included: DEFAULTS.included, price: DEFAULTS.price };
  } catch (e) {
    logged("gallery terms")(e);
    return { included: DEFAULTS.included, price: EARLIER_PRICE };
  }
}
