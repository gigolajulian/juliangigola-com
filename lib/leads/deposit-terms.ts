import { miniOf } from "@/lib/booking/minis";
import { CONTENT } from "@/lib/content";
import { halfOf, PAID, RATES, type PaidSlug } from "@/lib/rates";

/** The event slugs (`EVENTS`, `lib/booking/rules.ts`) that take a deposit on the site.
    This list decides it; `/api/slots` says nothing of a price.
    Client-safe, no server imports. In lib/leads because the invoices and the Stripe import read it too;
    lib/booking imports it from here. */
export const DEPOSIT_SESSIONS = PAID;
export type { PaidSlug };
/** A mini (`lib/booking/minis.ts`) takes its whole price on booking, so it counts: `depositFor` is that price. */
export const takesDeposit = (slug: string): boolean => (DEPOSIT_SESSIONS as readonly string[]).includes(slug) || !!miniOf(slug);

/** What a booking made before amounts were stored paid: every deposit was $100 then. Also what holds a date where no price is set. */
export const LEGACY_DEPOSIT = 100;
const priceOf = (slug: PaidSlug) =>
  slug === "model-test" ? RATES.modelTest.from : CONTENT.sessions.find((s) => s.slug === (slug === "digitals" ? "studio-digitals" : slug))?.from;
/** Each session's deposit in dollars with no extras: half its price (`halfOf`; Julian, 2026-12-30), so a price changed in /admin
    carries it. With extras it is `depositWith` (`lib/booking/extras.ts`), which the charge, the screens and the mails read.
    Here and not in `lib/booking/deposit.ts`, which pulls server code the client bundles must not. */
export const DEPOSIT: Record<PaidSlug, number> = Object.fromEntries(
  PAID.map((slug) => {
    const price = priceOf(slug);
    return [slug, price == null ? LEGACY_DEPOSIT : halfOf(price)];
  }),
) as Record<PaidSlug, number>;
/** The deposits and the one price that stood until that day: for a quote, a payment or a page from before it. */
export const DEPOSIT_WAS: Record<PaidSlug, number> = { portraits: 250, headshots: 200, graduation: 200, digitals: 150, "model-test": 100 };
export const depositWas = (slug: string) => (Object.hasOwn(DEPOSIT_WAS, slug) ? DEPOSIT_WAS[slug as PaidSlug] : LEGACY_DEPOSIT);
const PRICE_WAS: Partial<Record<string, number>> = { graduation: 400 };
/** The session's price behind a deposit taken with no total beside it (an intent made before then): the old deposit bought the old price. */
export const priceBehind = (slug: string, deposit: number | undefined, price: number) =>
  deposit === depositWas(slug) ? (PRICE_WAS[slug] ?? price) : price;
/** For a slug held as a plain string (a card's event slug). Never the site's own "studio-digitals": that one is `digitals` here. */
export const depositFor = (slug: string) => miniOf(slug)?.price ?? (slug in DEPOSIT ? DEPOSIT[slug as PaidSlug] : LEGACY_DEPOSIT);
export const CURRENCY = "usd";
export const DEPOSIT_KIND = "deposit";

/** Whether a paid intent is one of the site's deposits, not any other payment on the account: the site's own `kind`
    tag, in dollars. No amount check: an intent made at a price changed since the card opened must still book (or be
    refunded and alerted), never sit paid and unbooked as an ordinary payment (MAC audit of 8853ae1, 2026-12-03). */
export const isDeposit = (pi: { amount?: number; currency?: string; metadata?: { [k: string]: string } }) =>
  pi.metadata?.kind === DEPOSIT_KIND && pi.currency === CURRENCY;
