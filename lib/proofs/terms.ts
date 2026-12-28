import { readLog } from "@/lib/leads/activity-log";
import { findLead } from "@/lib/leads/lead-store";
import { WON, type Lead, type LeadEvent } from "@/lib/leads/leads";
import type { Sealer } from "@/lib/seal";
import { DEFAULTS } from "@/lib/proofs/proof-model";
import { logged } from "@/lib/utils";

/* ── what a new gallery includes and charges ──────────────────────
 * Extra photos are $25 and a Portraits session has 15 (Julian, 2026-12-28). A client who booked before keeps what they
 * were told: $15, and 20 for Portraits. A booking on the site from then on puts its `total` on its lead event
 * (`recordBooking`), so one without it is an earlier one. Where the records do not say, the client gets the kinder reading.
 * A number Julian types wins over all of this (`desk-api.ts`). Server only.
 * ─────────────────────────────────────────────────────────────── */

export const EARLIER_PRICE = 15;
export const PORTRAITS_INCLUDED = 15;
export const EARLIER_PORTRAITS = 20;
/** A client booked by hand has no site booking to read: their first payment or yes before this day counts as an earlier one. */
export const BY_HAND_BEFORE = "2026-12-30T08:00:00Z";

export type Terms = { included: number; price: number };

export function termsOf(lead: Lead, log: LeadEvent[]): Terms {
  // The lead keeps its last 50 events and the log all of them: the same booking twice changes nothing here.
  const all = [...log, ...lead.events];
  const cancelled = new Set(all.filter((e) => e.kind === "cancel").map((e) => e.ref));
  const booked = all.filter((e) => e.kind === "booking" && !cancelled.has(`cancel:${e.ref}`));
  const early = (at: string) => at < BY_HAND_BEFORE;
  const byHand =
    (WON.includes(lead.stage) && early(lead.stageAt)) ||
    (!!lead.deposit && early(lead.firstAt)) ||
    all.some((e) => early(e.at) && (e.kind === "payment" || (e.kind === "stage" && (WON as readonly unknown[]).includes(e.note))));
  const earlier = booked.length ? booked.some((e) => e.total == null) : byHand;
  // The session itself (its slug or name), not `shootTag`: that also reads "graduation portraits" as Portraits.
  const portraits = /^portraits?( (session|shoot))?$/i.test(lead.kind?.trim() ?? "");
  return {
    price: earlier ? EARLIER_PRICE : DEFAULTS.price,
    // no booking to read at all: 20, never a charge for a photo they were promised
    included: !portraits ? DEFAULTS.included : booked.length && !earlier ? PORTRAITS_INCLUDED : EARLIER_PORTRAITS,
  };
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
