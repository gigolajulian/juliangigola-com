import { MINIS, miniRule, type Mini } from "@/lib/booking/minis";
import type { Source } from "@/lib/analytics/source";

/* ── when Julian can be booked, for the site's own engine ──────────
 * Wednesday to Sunday from 10 AM Pacific, nothing
 * Monday or Tuesday. The last start is 7 PM. These are the defaults: Julian changes the week and
 * single dates from the lead desk (Hours), kept in the booking lock.
 * Client-safe: no server imports.
 * ─────────────────────────────────────────────────────────────── */

/** "60 minutes", "2 hours", "2 hours 15 minutes": the card and the confirmation mail say it the same way. */
export const duration = (min: number) =>
  min >= 120 ? `${Math.floor(min / 60)} hours${min % 60 ? ` ${min % 60} minutes` : ""}` : `${min} minutes`;

/** Minutes after midnight Pacific: the first start, the last start. */
export type Window = readonly [number, number];

/** Open hours per weekday (0 Sunday), minutes after midnight Pacific; null is closed. */
export const HOURS: (Window | null)[] = [[600, 1140], null, null, [600, 1140], [600, 1140], [600, 1140], [600, 1140]];

/** The week, plus dates ("2026-11-10") that differ from it: a window, or null for closed. */
export type Hours = { week: (Window | null)[]; days?: Record<string, Window | null> };
export const DEFAULT_HOURS: Hours = { week: HOURS };

/** The window open on `ymd`, a `weekday` (0 Sunday), or null. */
export const windowOn = (h: Hours, ymd: string, weekday: number): Window | null =>
  (h.days && ymd in h.days ? h.days[ymd] : h.week[weekday]) ?? null;

const isWindow = (w: unknown): w is Window =>
  Array.isArray(w) && w.length === 2 && w.every((m) => Number.isInteger(m) && m >= 0 && m <= 1440 && m % 15 === 0) && w[0] <= w[1];

/** `x` as Hours when it is well formed, dates before `today` dropped; else null. */
export function cleanHours(x: unknown, today: string): Hours | null {
  const h = x as Hours;
  if (!h || !Array.isArray(h.week) || h.week.length !== 7 || !h.week.every((w) => w === null || isWindow(w))) return null;
  const days: Record<string, Window | null> = {};
  for (const [d, w] of Object.entries(h.days ?? {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || (w !== null && !isWindow(w))) return null;
    if (d >= today) days[d] = w;
  }
  if (Object.keys(days).length > 400) return null;
  return { week: h.week.map((w) => (w ? [w[0], w[1]] : null)), days };
}

export type Rule = {
  title: string;
  /** Minutes. */
  length: number;
  /** Minutes between now and the earliest start. */
  notice: number;
  /** Minutes kept free after the session. */
  after: number;
  /** Minutes kept free before it, after whatever is already booked. */
  before?: number;
  /** Minutes between offered starts; the length when unset. */
  interval?: number;
  /** How many days ahead may be booked; unset, the picker's own reach. */
  ahead?: number;
  /** A call (Meet or phone), not a shoot. */
  call?: boolean;
  /** One date and its window only, whatever the week says: a mini session (`lib/booking/minis.ts`). */
  only?: { day: string; window: Window };
};

/* An hour each side of a shoot, to travel between locations on the same day. A start every hour, whatever the length
   (Julian, 2026-12-27). */
const SHOOT = { notice: 2880, before: 60, after: 60, interval: 60, ahead: 180 };
/** Minutes a call needs ahead: 6 hours, so a same-day call only with that much warning (Julian, 2026-12-24). */
const CALL_NOTICE = 360;
const CALL = { length: 15, after: 0, interval: 30, call: true };

/** Every bookable event, by its slug: the part after the slash in a session's `cal` ("juliangigola/portraits").
    A null prototype: a slug from a URL like "constructor" or "toString" finds nothing, not Object's own (audit 8853ae1). */
export const EVENTS: Record<string, Rule> = Object.assign(Object.create(null) as Record<string, Rule>, {
  portraits: { title: "Portraits", length: 90, ...SHOOT },
  headshots: { title: "Headshots", length: 45, ...SHOOT },
  graduation: { title: "Graduation photos", length: 90, ...SHOOT },
  digitals: { title: "Studio digitals", length: 45, ...SHOOT },
  "model-test": { title: "Model test", length: 60, ...SHOOT },
  editorial: { title: "Editorial call", notice: 1440, ahead: 180, ...CALL },
  campaign: { title: "Brand & Campaign Call", notice: 1440, ahead: 180, ...CALL },
  consultation: { title: "Consultation", notice: CALL_NOTICE, ...CALL },
  "music-call": { title: "Music call", notice: CALL_NOTICE, ...CALL },
  "wedding-call": { title: "Wedding call", notice: CALL_NOTICE, ...CALL },
});

/** Adds a mini (`lib/booking/minis.ts`) to EVENTS under its slug. */
export const registerMini = (m: Mini) => (EVENTS[m.slug] = miniRule(m));
MINIS.forEach(registerMini);

/** A cancel 48 hours or more before the start refunds 90% of the deposit
    (10% is the booking fee: no refund is free, and it covers Stripe's own fee, which a refund does
    not return), 24 hours or more refunds 70%, under 24 hours none. A booking made before the fee
    (no `fee` on its record) was sold a full refund and keeps it. */
export const REFUND_HOURS = 48;
export const PART_HOURS = 24;
export const EARLY_SHARE = 0.9;
export const PART_SHARE = 0.7;
/** The percent kept on an early cancel, stamped on each new paid booking's record. */
export const BOOKING_FEE = 10;
/** A booking can be moved until this many hours before it starts. */
export const MOVE_HOURS = 24;
/** The heads-up mail goes out this many hours ahead, while the early refund is still open. */
export const HEADS_UP_HOURS = 72;
/* The share of the deposit a cancel returns now: 0.9 (1 before the fee), 0.7 or 0; a mini 1 or 0. Julian
   (2026-11-03, "refund by first time"): judged against the time first booked,
   so moving a session out and then cancelling does not earn a better refund.
   A session moved earlier is judged by its new, earlier time. Only for a paid booking: one with no deposit
   refunds nothing, and its callers say so themselves. */
export const refundShare = (r: { start: string; firstStart?: string; fee?: number; full?: boolean }, now = Date.now()): number => {
  const hours = (Math.min(Date.parse(r.start), Date.parse(r.firstStart ?? r.start)) - now) / 36e5;
  if (r.full) return hours >= MINI_REFUND_HOURS ? 1 : 0;
  return hours >= REFUND_HOURS ? (r.fee ? EARLY_SHARE : 1) : hours >= PART_HOURS ? PART_SHARE : 0;
};
/** A client may move a booking this many times; after that it stays or is cancelled. */
export const MAX_MOVES = 2;
/** The deposit's terms in one line, for the details and the deposit steps. */
export const DEPOSIT_POLICY =
  "90% refund up to 48 hours before the shoot, 70% up to 24 hours. Reschedule up to two times, until 24 hours before.";
/** A mini (`full`, paid in full): the whole payment back 7 days or more before it, no booking fee, nothing after.
    It moves once at most, still not inside the last 24 hours (`MOVE_HOURS`). Julian, 2026-12-14. */
export const MINI_REFUND_HOURS = 168;
export const MINI_MOVES = 1;
/** The mini's policy in one line, for the pay step and the manage page. */
export const MINI_POLICY = "Refundable up to 7 days before. After that, move your time once or send someone in your place.";
/** How a mini sends someone else: no name change on the site, a reply to the confirmation. */
export const MINI_SEND = "To send someone in your place, reply to your confirmation email with their name.";
/** The cents a cancel returns of a deposit of `usd` dollars. */
// shortcut: the mails and screens print the dollars raw, whole only while every deposit divides by 10; format cents if one stops.
export const refundCents = (usd: number, share: number) => Math.round(usd * 100 * share);

/** A visitor's booking, checked by `parseBooking` in `lib/booking/engine.ts`. */
export type Booking = {
  slug: string;
  /** ISO 8601, UTC. */
  start: string;
  timeZone: string;
  name: string;
  email: string;
  phone?: string;
  where?: string;
  notes?: string;
  /** The extras picked, as `cleanExtras` writes them (`lib/booking/extras.ts`); unset for none. */
  extras?: string;
  /** The visit's first-touch bucket (`lib/analytics/source.ts`), for the lead's "where they came from". */
  source?: Source;
  /** The site behind an "other" visit ("chatgpt.com"). */
  cameFrom?: string;
};
