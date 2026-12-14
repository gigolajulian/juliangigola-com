import { miniOf } from "@/lib/booking/minis";

/** The event slugs (`EVENTS`, `lib/booking/rules.ts`) that take a deposit on the site.
    This list decides it; `/api/slots` says nothing of a price.
    Client-safe, no server imports. In lib/leads because the invoices and the Stripe import read it too;
    lib/booking imports it from here. */
export const DEPOSIT_SESSIONS = ["portraits", "headshots", "graduation", "digitals", "model-test"] as const;
export type PaidSlug = (typeof DEPOSIT_SESSIONS)[number];
/** A mini (`lib/booking/minis.ts`) takes its whole price on booking, so it counts: `depositFor` is that price. */
export const takesDeposit = (slug: string): boolean => (DEPOSIT_SESSIONS as readonly string[]).includes(slug) || !!miniOf(slug);

/** Each session's deposit in dollars, set by Julian.
    The one place the figure lives: the charge, the screens and the mails all read it.
    Here and not in `lib/booking/deposit.ts`, which pulls server code the client bundles must not. */
export const DEPOSIT: Record<PaidSlug, number> = { portraits: 250, headshots: 200, graduation: 200, digitals: 150, "model-test": 100 };
/** What a booking made before amounts were stored paid: every deposit was $100 then. */
export const LEGACY_DEPOSIT = 100;
/** For a slug held as a plain string (a card's event slug). Never the site's own "studio-digitals": that one is `digitals` here. */
export const depositFor = (slug: string) => miniOf(slug)?.price ?? (slug in DEPOSIT ? DEPOSIT[slug as PaidSlug] : LEGACY_DEPOSIT);
export const CURRENCY = "usd";
export const DEPOSIT_KIND = "deposit";

/** Whether a paid intent is one of the site's deposits, not any other payment on the account: the site's own `kind`
    tag, in dollars. No amount check: an intent made at a price changed since the card opened must still book (or be
    refunded and alerted), never sit paid and unbooked as an ordinary payment (MAC audit of 8853ae1, 2026-12-03). */
export const isDeposit = (pi: { amount?: number; currency?: string; metadata?: { [k: string]: string } }) =>
  pi.metadata?.kind === DEPOSIT_KIND && pi.currency === CURRENCY;
