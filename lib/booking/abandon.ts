import { takesDeposit } from "@/lib/leads/deposit-terms";
import { asRecord } from "@/lib/json";
import { DAY_MS, whenPT } from "@/lib/time-zone";
import { EVENTS } from "@/lib/booking/rules";
import { cleanExtras, extraWords } from "@/lib/booking/extras";
import { isEmail } from "@/lib/utils";

/* ── someone leaves the details step with their email typed ──────
 * The picker (`components/booking/picker/use-abandon.ts`) beacons one POST to /api/book/abandon when a visitor on a
 * paid session's "Your details" step leaves with a valid email in the box and has not gone on to the deposit. The route
 * (`app/api/book/abandon`) keeps a lead for it (`lib/leads/abandon.ts`). Client-safe: no server imports.
 * ─────────────────────────────────────────────────────────────── */

export const ABANDON_URL = "/api/book/abandon";

/** What the beacon sends. `source` is optional and only stored; the picker leaves it out until a visit's source is captured. */
export type AbandonBody = { slug: string; email: string; name?: string; phone?: string; slot?: string; source?: string; extras?: string };

export type ParsedAbandon =
  | { ok: true; slug: string; email: string; name: string; phone?: string; slot?: string; source?: string; extras?: string }
  /** `quiet`: the honeypot was filled, so the route answers ok and keeps nothing. */
  | { ok: false; reason: string; quiet?: true };

/** A beacon's body, checked: a paid session's event slug (`takesDeposit`, as the waitlist), an address, and every text capped. */
export function parseAbandon(raw: unknown, now = Date.now()): ParsedAbandon {
  const b = asRecord(raw);
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");
  // The honeypot: the picker never sends `company`.
  if (text(b.company, 1)) return { ok: false, reason: "No.", quiet: true };
  const slug = typeof b.slug === "string" ? b.slug : "";
  if (!Object.hasOwn(EVENTS, slug) || !takesDeposit(slug)) return { ok: false, reason: "Not a paid session." };
  const email = typeof b.email === "string" ? b.email.trim() : "";
  if (!isEmail(email)) return { ok: false, reason: "That email does not look right." };
  const at = typeof b.slot === "string" ? Date.parse(b.slot) : NaN;
  const phone = text(b.phone, 20);
  const source = text(b.source, 40);
  const extras = cleanExtras(slug, b.extras);
  return {
    ok: true,
    slug,
    email,
    name: text(b.name, 80),
    ...(/^\+\d{8,15}$/.test(phone) ? { phone } : {}),
    // A time no further back than yesterday and no further ahead than the booking reach, as an ISO string.
    ...(at > now - DAY_MS && at < now + 400 * DAY_MS ? { slot: new Date(at).toISOString() } : {}),
    ...(source ? { source } : {}),
    ...(extras ? { extras } : {}),
  };
}

/** "Portraits, Sat, Dec 20, 6:00 PM PST": the line on the lead's timeline and in the mail. */
export const abandonNote = (slug: string, slot?: string, extras?: string) =>
  [EVENTS[slug]?.title ?? slug, ...extraWords(slug, extras), slot ? whenPT(slot) : ""].filter(Boolean).join(", ");
