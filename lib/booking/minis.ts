import type { Rule, Window } from "@/lib/booking/rules";

/* ── mini sessions ────────────────────────────────────────────────
 * A dated card on /book: 20-minute slots on one day, paid in full, with a set look.
 * Each mini books through the same engine as a session, as its own event slug
 * (`registerMini` in `lib/booking/rules.ts` adds it to EVENTS), so the calendar, the holds,
 * the deposit and the lock all apply. Its slots ignore my weekly Hours: only `day` is open.
 * Client-safe: no server imports.
 * ─────────────────────────────────────────────────────────────── */

export type Mini = {
  /** The event slug: lower case, no spaces, never one of EVENTS' own ("valentines-minis-2027"). */
  slug: string;
  /** The card's heading: "Valentine's minis". */
  title: string;
  /** The one open day, "2027-02-14", Pacific. */
  day: string;
  /** First start and last start, minutes after midnight Pacific (a multiple of 20 from `first`). */
  first: number;
  last: number;
  /** Minutes: always 20 for now. */
  length: number;
  /** Dollars, paid in full when booking. */
  price: number;
  /** One line on the look: "20 minutes on red gel seamless, five retouched frames." */
  look: string;
  /** Where: "Studio in San Jose." Fixed, so the picker does not ask for an address. */
  place: string;
};

/** The minis on sale. Empty until I set a date and a price.
    To run one, add an entry here, e.g.
      { slug: "valentines-minis-2027", title: "Valentine's minis", day: "2027-02-14", first: 600, last: 940,
        length: 20, price: 150, look: "20 minutes on red gel seamless, five retouched frames.", place: "Studio in San Jose." }
    and ship. It lists itself on /api/minis and drops off the day after. */
export const MINIS: Mini[] = [];

export const miniOf = (slug: string): Mini | undefined => MINIS.find((m) => m.slug === slug);

/** How many 20-minute slots the day has. */
export const miniTotal = (m: Mini) => Math.floor((m.last - m.first) / m.length) + 1;

/** The booking rule a mini runs on: its day only, back to back, nothing kept free around it. */
export const miniRule = (m: Mini): Rule => ({
  title: m.title,
  length: m.length,
  notice: 120,
  before: 0,
  after: 0,
  interval: m.length,
  only: { day: m.day, window: [m.first, m.last] as Window },
});
