import { isSession, priceOfEvent, SESSIONS } from "@/lib/booking/catalog";
import { EVENTS, type Rule } from "@/lib/booking/rules";
import { depositFor } from "@/lib/leads/deposit-terms";
import { RATES, type ExtraKey } from "@/lib/rates";

/* ── extras on a paid session ─────────────────────────────────────
 * Picked on the details step (Julian, 2026-12-27). They go on the balance and the deposit stays,
 * but for editorial portraits on a digitals visit: then the deposit is half of the whole (`depositWith`, Julian, 2026-12-29).
 * Extra photos are not among them: they are sold in the gallery, once the client has seen the frames (`lib/proofs`).
 * They travel as one string ("time,rush"), which a PaymentIntent's metadata can hold, and are read again by
 * `cleanExtras` at every step. The prices are in content/rates.json and never taken from a request.
 * Client-safe: no server imports.
 * ─────────────────────────────────────────────────────────────── */

export type { ExtraKey };
export type Extras = Partial<Record<ExtraKey, boolean>>;

export const EXTRA_MINUTES = 30;
/** The minutes an extra adds. At most one of these to a session: the picker knows one longer length (`longerBy`). */
const MINUTES: Partial<Record<ExtraKey, number>> = { time: EXTRA_MINUTES, editorial: EVENTS["model-test"].length };
export const EXTRA_PRICE: Record<ExtraKey, number> = RATES.extras;

/** What each session offers, in the order it is listed, by event slug. None for a session not here. */
const OFFERS = RATES.offers;
export const offersOf = (slug: string): ExtraKey[] => (Object.hasOwn(OFFERS, slug) ? OFFERS[slug] : []);

/** What the extra half hour is for. */
const LOOK: Record<string, string> = { headshots: "one more look", graduation: "a third outfit" };
export const extraName = (slug: string, k: ExtraKey) =>
  ({
    time: `${EXTRA_MINUTES} more minutes, ${LOOK[slug] ?? "a third look"}`,
    second: "Second graduate",
    rush: "Photos in 48 hours",
    editorial: "Editorial portraits, same visit",
  })[k];
/** What the editorial portraits come with, from the model test, without its length: "one styled look, 5 retouched photos". */
export const EDITORIAL_GETS = RATES.modelTest.includes
  .filter((x) => !/^one hour$/i.test(x))
  .map((x) => x[0].toLowerCase() + x.slice(1))
  .join(", ");

/** Any extras text as the ones this session offers. What it does not offer, or cannot read, is dropped and never an error:
    the webhook reads this too, and a refusal there would refund a paid booking. */
export function parseExtras(slug: string, raw: unknown): Extras {
  const asked: string[] = typeof raw === "string" ? raw.split(",") : [];
  return Object.fromEntries(
    offersOf(slug)
      .filter((k) => asked.includes(k))
      .map((k) => [k, true]),
  );
}
export const writeExtras = (slug: string, x: Extras) =>
  offersOf(slug)
    .filter((k) => x[k])
    .join(",");
/** The same text, made safe; "" for none. */
export const cleanExtras = (slug: string, raw: unknown) => writeExtras(slug, parseExtras(slug, raw));

/** Each extra picked as a bill line: what, and its dollars. */
export function extraLines(slug: string, raw: unknown): [string, number][] {
  const x = parseExtras(slug, raw);
  return offersOf(slug)
    .filter((k) => x[k])
    .map((k) => [extraName(slug, k), EXTRA_PRICE[k]]);
}
/** The extras picked, to sit in one sentence: "30 more minutes for a third look, photos in 48 hours". */
export const extraWords = (slug: string, raw: unknown) =>
  extraLines(slug, raw).map(([what]) => (what[0].toLowerCase() + what.slice(1)).replace(", same", " in the same").replace(", ", " for "));
export const extrasTotal = (slug: string, raw: unknown) => extraLines(slug, raw).reduce((t, [, usd]) => t + usd, 0);
/** The minutes this one adds, 0 for none. */
export const minutesOfExtra = (k: ExtraKey) => MINUTES[k] ?? 0;
const addUp = (ks: ExtraKey[]) => ks.reduce((t, k) => t + minutesOfExtra(k), 0);
export const extraMinutes = (slug: string, raw: unknown) => {
  const x = parseExtras(slug, raw);
  return addUp(offersOf(slug).filter((k) => x[k]));
};
/** The most minutes this session's extras can add: what a "tight" start has no room for. */
export const longerBy = (slug: string) => addUp(offersOf(slug));

/** The deposit in dollars for a session and its extras: the one place that says it, for the charge, the screens and the mails.
    Half of the whole with editorial portraits added, to the nearest $10 so a refund's share is whole dollars; else the session's own. */
export function depositWith(slug: string, raw?: unknown): number {
  const price = priceOfEvent(slug);
  return parseExtras(slug, raw).editorial && price != null ? Math.round((price + extrasTotal(slug, raw)) / 20) * 10 : depositFor(slug);
}

/** What a booking promises, as its session lists it. Digitals are unretouched with no count; editorial portraits added bring theirs. */
export const promises = (slug: string, raw?: unknown): string[] =>
  parseExtras(slug, raw).editorial ? RATES.modelTest.includes : isSession(slug) ? SESSIONS[slug].includes : [];

/** The booking rule of `slug` with its extras' time in the length. Every check of a time and every end reads this one. */
export function ruleFor(slug: string, raw?: unknown): Rule | undefined {
  const rule = EVENTS[slug];
  const more = rule ? extraMinutes(slug, raw) : 0;
  return more ? { ...rule, length: rule.length + more } : rule;
}

/** Travel is worked out by hand, so a figure for a shoot away from the studio says it is not in it. */
export const plusTravel = (where?: string) => (where && !/studio/i.test(where) ? ", plus any travel" : "");

/** The extras a booking truly has. A lock Worker older than the site stores the text of an extra it does not know and books
    the short time, so the length has to agree too. */
export const keptExtras = (r: { slug: string; extras?: string; start: string; end: string }) =>
  (Date.parse(r.end) - Date.parse(r.start)) / 6e4 < (ruleFor(r.slug, r.extras)?.length ?? 0) ? undefined : r.extras;
/** For my own mail: extras paid-for clients picked that the booking did not keep (a lock Worker older than the site). */
export const lostExtras = (slug: string, asked?: string, kept?: string) =>
  asked && asked !== kept ? [`NOT SAVED, add by hand: ${extraWords(slug, asked).join(", ")}, $${extrasTotal(slug, asked)}.`] : [];

/** What a booking still owes after the shoot, and its extras in words. `due` is unset where no total was kept (a quote,
    or a booking from before totals): the mails then name no figure. A full gift paid the session, not the extras. */
export function owedOn(r: { slug: string; extras?: string; total?: number; deposit?: number; paidInFull?: string }) {
  const added = extraWords(r.slug, r.extras);
  const due = r.paidInFull ? extrasTotal(r.slug, r.extras) : r.total != null && r.deposit != null ? r.total - r.deposit : undefined;
  // Below zero the total is wrong (an old lock Worker, `keptExtras`): no figure is better than that one.
  return { ...(added.length ? { added } : {}), ...(due != null && due >= 0 ? { due } : {}) };
}
