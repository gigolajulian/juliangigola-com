import { isSession, photosOf, priceOfEvent, SESSIONS } from "@/lib/booking/catalog";
import { EVENTS, type Rule } from "@/lib/booking/rules";
import { depositFor } from "@/lib/leads/deposit-terms";
import { halfOf, RATES, type ExtraKey } from "@/lib/rates";

/* ── extras on a paid session ─────────────────────────────────────
 * Picked on the details step (Julian, 2026-12-27). The deposit is half of the whole with them (`depositWith`; Julian,
 * 2027-01-02: "my policy is usually 50% deposit"), travel never in it. Portraits or a model test on a digitals visit
 * ("editorial", "modeltest", `PAIRS`) are one of the two to a visit, never both (`parseExtras`).
 * Extra photos are not among them: they are sold in the gallery, once the client has seen the frames (`lib/proofs`).
 * They travel as one string ("time,rush"), which a PaymentIntent's metadata can hold, and are read again by
 * `cleanExtras` at every step. The prices are in content/rates.json and never taken from a request.
 * Client-safe: no server imports.
 * ─────────────────────────────────────────────────────────────── */

export type { ExtraKey };
export type Extras = Partial<Record<ExtraKey, boolean>>;

export const EXTRA_MINUTES = 30;
/** The extras that are a second session in the same visit, the first one picked kept: never both. */
export const PAIRS = ["editorial", "modeltest"] as const satisfies readonly ExtraKey[];
export type Pair = (typeof PAIRS)[number];
const isPair = (k: ExtraKey): k is Pair => (PAIRS as readonly string[]).includes(k);
/** The minutes an extra adds. At most one of these to a session: the picker knows one longer length (`longerBy`). */
const MINUTES: Partial<Record<ExtraKey, number>> = { time: EXTRA_MINUTES, editorial: EVENTS.portraits.length, modeltest: EVENTS["model-test"].length };
/** A session on a digitals visit: its own price, less what booking the two together takes off. */
const paired = (from: number | null | undefined) => Math.max(0, (from ?? 0) - RATES.together.off);
export const EXTRA_PRICE: Record<ExtraKey, number> = { ...RATES.extras, editorial: paired(SESSIONS.portraits.from), modeltest: paired(SESSIONS["model-test"].from) };

/** What each session offers, in the order it is listed, by event slug. None for a session not here. */
const OFFERS = RATES.offers;
/** Every extra the session knows, sold today or not: a booking already made keeps its own. */
const known = (slug: string): ExtraKey[] => (Object.hasOwn(OFFERS, slug) ? OFFERS[slug] : []);
/** With no price set on the added session, or none on the session, there is no sum to charge half of: not offered. */
const sold = (slug: string, k: ExtraKey) => !isPair(k) || (EXTRA_PRICE[k] > 0 && priceOfEvent(slug) != null);
/** The extras on sale now, for a screen or a new booking. */
export const offersOf = (slug: string): ExtraKey[] => known(slug).filter((k) => sold(slug, k));

/** The added session in a sentence: "No open time fits the model test too." */
export const PAIR_WORD: Record<Pair, string> = { editorial: "portraits", modeltest: "model test" };
/** What the extra half hour is for. */
const LOOK: Record<string, string> = { headshots: "one more look", graduation: "a third outfit" };
export const extraName = (slug: string, k: ExtraKey) =>
  ({
    time: `${EXTRA_MINUTES} more minutes, ${LOOK[slug] ?? "a third look"}`,
    second: "Second graduate",
    rush: "Photos in 48 hours",
    tether: "Tethering",
    backdrop: "Studio backdrop on location",
    editorial: "Portraits, same visit",
    modeltest: "Model test, same visit",
  })[k];
/** What it means, after its price, where the name does not say. "we" is Julian's own wording (2027-01-02). */
export const EXTRA_GIST: Partial<Record<ExtraKey, string>> = {
  tether: "see your photos while we shoot",
  backdrop: "needs a large room or rented studio",
};
/** What the added Portraits come with (the "editorial" extra), from the session's own list: "two looks, 15 retouched photos". */
export const EDITORIAL_LOOKS = SESSIONS.portraits.includes.find((x) => /\blooks?$/i.test(x))?.toLowerCase() ?? "";
export const EDITORIAL_GETS = [EDITORIAL_LOOKS, photosOf("portraits")].filter(Boolean).join(", ");
/** The digitals in that visit: "6 digitals, unretouched". */
export const DIGITALS_GETS = `${RATES.together.digitals} digitals, unretouched`;
/** What a model test added to digitals comes with: "one styled look, 6 retouched photos". The digitals stay as listed. */
export const MODEL_TEST_PHOTOS = `${RATES.together.modelTestPhotos} retouched photos`;
export const MODEL_TEST_GETS = `one styled look, ${MODEL_TEST_PHOTOS}`;

/** Any extras text as the ones this session knows. What it does not know, or cannot read, is dropped and never an error:
    the webhook reads this too, and a refusal there would refund a paid booking. */
export function parseExtras(slug: string, raw: unknown): Extras {
  const asked: string[] = typeof raw === "string" ? raw.split(",") : [];
  const picked = known(slug).filter((k) => asked.includes(k));
  const pair = picked.find(isPair);
  return Object.fromEntries(picked.filter((k) => !isPair(k) || k === pair).map((k) => [k, true]));
}
/** The session added to this visit, if any: "editorial" (Portraits) or "modeltest". */
export const pairOf = (slug: string, raw: unknown): Pair | undefined => PAIRS.find((k) => parseExtras(slug, raw)[k]);
export const writeExtras = (slug: string, x: Extras) =>
  known(slug)
    .filter((k) => x[k])
    .join(",");
/** The same text, made safe; "" for none. */
export const cleanExtras = (slug: string, raw: unknown) => writeExtras(slug, parseExtras(slug, raw));

/** A shoot at the client's own place, by the answer `WHERE` (picker/parts.tsx) starts it with: not my studio, outdoors or a campus. */
export const atClient = (where?: string) => /^(?:Your|On) location\b/.test(where ?? "");
/** In my studio. A place the client typed can say "studio" too ("Your location: a rented studio"), so the answer before it decides. */
export const atStudio = (where?: string) => /studio/i.test(where ?? "") && !atClient(where) && !/^(?:Outdoor|On campus)\b/.test(where ?? "");
/** The same text for a shoot at `where`: the backdrop is sold only at the client's place. */
export const extrasAt = (slug: string, raw: unknown, where?: string) =>
  writeExtras(slug, { ...parseExtras(slug, raw), ...(atClient(where) ? {} : { backdrop: false }) });

/** Each extra picked as a bill line: what, and its dollars. */
export function extraLines(slug: string, raw: unknown): [string, number][] {
  const x = parseExtras(slug, raw);
  return known(slug)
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
/* shortcut: one longer length for both pairs, the longer of the two, so a model test (60) is not offered at a start with
   room for 60 to 89 minutes. Upgrade to a `tight` list per extra if that ever costs a booking. */
const most = (ks: ExtraKey[]) => addUp(ks.filter((k) => !isPair(k))) + Math.max(0, ...ks.filter(isPair).map(minutesOfExtra));
export const extraMinutes = (slug: string, raw: unknown) => {
  const x = parseExtras(slug, raw);
  return addUp(known(slug).filter((k) => x[k]));
};
/** The most minutes this session's extras can add: what a "tight" start has no room for. */
export const longerBy = (slug: string) => most(known(slug));

/** What a session and its extras cost together, or null where no price is set. */
export const totalOf = (slug: string, raw?: unknown): number | null => {
  const price = priceOfEvent(slug);
  return price == null ? null : price + extrasTotal(slug, raw);
};

/** The deposit in dollars for a session and its extras: the one place that says it, for the charge, the screens and the mails.
    Half of the whole, before travel. A mini (paid in full) or a session with no price has no total: `depositFor`. */
export function depositWith(slug: string, raw?: unknown): number {
  const total = totalOf(slug, raw);
  return total == null ? depositFor(slug) : halfOf(total);
}
/** The deposit a gift code stands for: the session's own, as it was bought, with the extras left on the balance. A pair's is
    half of the two together, which a gift must reach. */
export const giftDeposit = (slug: string, raw?: unknown) => (pairOf(slug, raw) ? depositWith(slug, raw) : depositFor(slug));

/** What a booking promises, as its session lists it. Digitals are unretouched with no count; Portraits added bring theirs,
    a model test added its own list with the pair's count of photos. */
export const promises = (slug: string, raw?: unknown): string[] => {
  const pair = pairOf(slug, raw);
  if (pair === "editorial") return SESSIONS.portraits.includes;
  if (pair === "modeltest") return SESSIONS["model-test"].includes.map((x) => (/retouched photos$/i.test(x) ? MODEL_TEST_PHOTOS : x));
  return isSession(slug) ? SESSIONS[slug].includes : [];
};

/** The booking rule of `slug` with its extras' time in the length. Every check of a time and every end reads this one. */
export function ruleFor(slug: string, raw?: unknown): Rule | undefined {
  const rule = EVENTS[slug];
  const more = rule ? extraMinutes(slug, raw) : 0;
  return more ? { ...rule, length: rule.length + more } : rule;
}

/** Travel is worked out by hand, so a figure for a shoot away from the studio says it is not in it. */
export const plusTravel = (where?: string) => (where && !atStudio(where) ? ", plus any travel" : "");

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
