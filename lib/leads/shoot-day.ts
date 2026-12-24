/* ── a lead's shoot date ──────────────────────────────────────────
 * `when` is what the site booked: a session or a call, with a calendar event, reminders, a refund and a cancel behind it.
 * `shootOn` is a date Julian set by hand (lib/flags/leadrules.ts), "2027-01-10" or "2027-01-10T14:30", Pacific. It is kept
 * apart so nothing that acts on a booking ever acts on it: no mail, no calendar event, no refund.
 * ─────────────────────────────────────────────────────────────── */
import { instantIn } from "@/lib/booking/slots";
import { TZ } from "@/lib/time-zone";
import type { Lead } from "@/lib/leads/leads";

type Dated = Pick<Lead, "when" | "shootOn">;

export const isShootOn = (v: unknown): v is string => {
  const day = typeof v === "string" ? /^(\d{4}-\d{2}-\d{2})(T([01]\d|2[0-3]):[0-5]\d)?$/.exec(v)?.[1] : undefined;
  // The round trip refuses February 30.
  return !!day && !isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
};

/** A hand date as an instant; noon when it has no time. */
export const shootIso = (on: string): string => {
  const [y, m, d, h = 12, min = 0] = on.split(/\D/).map(Number);
  return new Date(instantIn(y, m, d, h * 60 + min)).toISOString();
};

/** The shoot: the date set by hand, else the site's. */
export const sessionIso = (l: Dated): string | undefined => (l.shootOn ? shootIso(l.shootOn) : l.when);
/** Every date on a lead: a call on the site and a shoot set by hand can both stand. */
export const datesOf = (l: Dated): string[] => [l.when, l.shootOn && shootIso(l.shootOn)].filter((d): d is string => !!d);

const dayFmt = { timeZone: TZ, weekday: "short", month: "short", day: "numeric" } as const;
/** The shoot in words, "Sun, Jan 10, 2:30 PM"; no time when he gave none. */
export const sessionLabel = (l: Dated): string | undefined => {
  const at = sessionIso(l);
  const timed = !l.shootOn || l.shootOn.includes("T");
  return (
    at && new Intl.DateTimeFormat("en-US", { ...dayFmt, ...(timed ? { hour: "numeric", minute: "2-digit" } : {}) }).format(new Date(at))
  );
};
