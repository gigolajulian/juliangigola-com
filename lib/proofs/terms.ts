import { readLog } from "@/lib/leads/activity-log";
import { findLead } from "@/lib/leads/lead-store";
import { ANSWERS_SEP } from "@/lib/booking/call-questions";
import { WON, type Lead, type LeadEvent } from "@/lib/leads/leads";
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

/** The session itself (its slug or name), not `shootTag`: that also reads "graduation portraits" as Portraits. */
const word = (kind = "") =>
  kind
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, " ")
    .replace(/ (session|shoot|photos)$/, "")
    .replace(/s$/, "");
const promised = (kind?: string) =>
  photoCount(Object.values(SESSIONS).find((s) => word(s.slug) === word(kind))?.includes) ?? DEFAULTS.included;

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
  // What each new booking promised. One from before `photos` was stored names its session first in its note, and never counts under 10.
  const said = booked.flatMap(
    (e) => e.photos ?? (e.total == null ? [] : Math.max(DEFAULTS.included, promised(e.note?.split(ANSWERS_SEP)[0]))),
  );
  // An earlier client, or no booking to read at all: 20 for Portraits, never a charge for a photo they were promised.
  const floor = booked.length && !earlier ? promised(lead.kind) : word(lead.kind) === "portrait" ? EARLIER_PORTRAITS : DEFAULTS.included;
  // The most of it all: nothing here says which shoot the gallery is of.
  return { price: earlier ? EARLIER_PRICE : DEFAULTS.price, included: Math.max(floor, ...said) };
}

/** What an extra photo costs someone. `theirs`: they are a client already, so it is their gallery's price. */
export type PhotoPrice = { price: number; theirs: boolean };
/** What a reply draft may tell `email` an extra photo costs, or undefined when the records do not say who they are: he checks.
    `client`: their mail reads as a client's, so a lead that shows no session is not proof of a new one. */
export async function photoPriceFor(kv: Parameters<typeof findLead>[0], s: Sealer, email: string, client: boolean): Promise<PhotoPrice | undefined> {
  try {
    const [{ id, lead }, own] = await Promise.all([findLead(kv, s, email), s.id(email)]);
    // Someone listed on another person's lead: that gallery is not theirs.
    if (lead && id !== own) return undefined;
    const log = lead ? await readLog(kv, s, id) : [];
    const theirs = !!lead && (WON.includes(lead.stage) || [...log, ...lead.events].some((e) => e.kind === "booking" || e.kind === "payment"));
    if (client && !theirs) return undefined;
    return { price: lead ? termsOf(lead, log).price : DEFAULTS.price, theirs };
  } catch (e) {
    logged("draft photo price")(e);
    return undefined;
  }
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
