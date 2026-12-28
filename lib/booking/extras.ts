import { EVENTS, type Rule } from "@/lib/booking/rules";

/* ── extras on a paid session ─────────────────────────────────────
 * Picked on the details step (Julian, 2026-12-27). They go on the balance: the deposit never changes.
 * Extra photos are not among them: they are sold in the gallery, once the client has seen the frames (`lib/proofs`).
 * They travel as one string ("time,rush"), which a PaymentIntent's metadata can hold, and are read again by
 * `cleanExtras` at every step. The prices are here and never taken from a request.
 * Client-safe: no server imports.
 * ─────────────────────────────────────────────────────────────── */

export type ExtraKey = "time" | "second" | "rush";
export type Extras = Partial<Record<ExtraKey, boolean>>;

export const EXTRA_MINUTES = 30;
export const EXTRA_PRICE: Record<ExtraKey, number> = { time: 150, second: 100, rush: 100 };

/** What each session offers, in the order it is listed, by event slug. None for a session not here. */
const OFFERS: Record<string, ExtraKey[]> = {
  portraits: ["time", "rush"],
  headshots: ["time"],
  graduation: ["second", "time", "rush"],
};
export const offersOf = (slug: string): ExtraKey[] => (Object.hasOwn(OFFERS, slug) ? OFFERS[slug] : []);

/** What the extra half hour is for. */
const LOOK: Record<string, string> = { headshots: "one more look", graduation: "a third outfit" };
export const extraName = (slug: string, k: ExtraKey) =>
  k === "time"
    ? `${EXTRA_MINUTES} more minutes, ${LOOK[slug] ?? "a third look"}`
    : k === "second"
      ? "Second graduate"
      : "Photos in 48 hours";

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
  extraLines(slug, raw).map(([what]) => (what[0].toLowerCase() + what.slice(1)).replace(", ", " for "));
export const extrasTotal = (slug: string, raw: unknown) => extraLines(slug, raw).reduce((t, [, usd]) => t + usd, 0);
export const extraMinutes = (slug: string, raw: unknown) => (parseExtras(slug, raw).time ? EXTRA_MINUTES : 0);

/** The booking rule of `slug` with its extra time in the length. Every check of a time and every end reads this one. */
export function ruleFor(slug: string, raw?: unknown): Rule | undefined {
  const rule = EVENTS[slug];
  const more = rule ? extraMinutes(slug, raw) : 0;
  return more ? { ...rule, length: rule.length + more } : rule;
}

/** Travel is worked out by hand, so a figure for a shoot away from the studio says it is not in it. */
export const plusTravel = (where?: string) => (where && !/studio/i.test(where) ? ", plus any travel" : "");

/** For my own mail: extras paid-for clients picked that the booking did not keep (a lock Worker older than the site). */
export const lostExtras = (slug: string, asked?: string, kept?: string) =>
  asked && asked !== kept ? [`NOT SAVED, add by hand: ${extraWords(slug, asked).join(", ")}, $${extrasTotal(slug, asked)}.`] : [];

/** What a booking still owes after the shoot, and its extras in words. `due` is unset where no total was kept (a quote,
    or a booking from before totals): the mails then name no figure. A full gift paid the session, not the extras. */
export function owedOn(r: { slug: string; extras?: string; total?: number; deposit?: number; paidInFull?: string }) {
  const added = extraWords(r.slug, r.extras);
  const due = r.paidInFull ? extrasTotal(r.slug, r.extras) : r.total != null && r.deposit != null ? r.total - r.deposit : undefined;
  return { ...(added.length ? { added } : {}), ...(due != null ? { due } : {}) };
}
