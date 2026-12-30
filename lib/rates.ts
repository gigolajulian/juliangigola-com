/* ── my public prices, other than the sessions' own ───────────────
 * `content/rates.json`, checked at build: deposits, the model test, extras and travel. A session's price, photos and
 * words are in `content/site.json`, which Pages and work edits too. Still typed elsewhere: an extra gallery photo
 * (`lib/proofs/`) and cover design (`lib/booking/service-pages.ts`). The repo is public: a private rate never goes in either file.
 * A bad field throws, so the deploy fails and the site keeps its last good prices.
 * Client-safe. Relative imports, as in `lib/content.ts`.
 * ─────────────────────────────────────────────────────────────── */

import raw from "../content/rates.json";
import { contentChecks, isRecord } from "./json";

export const RATES_PATH = "content/rates.json";
export const PAID = ["portraits", "headshots", "graduation", "digitals", "model-test"] as const;
export type PaidSlug = (typeof PAID)[number];
const PRICED = ["time", "second", "rush"] as const;
/** "editorial" is the Portraits session added to a digitals visit: `lib/booking/extras.ts` works out its price. */
export const EXTRAS = [...PRICED, "editorial"] as const;
export type ExtraKey = (typeof EXTRAS)[number];

export type Rates = {
  /** Dollars that hold the date, by event slug. */
  deposits: Record<PaidSlug, number>;
  /** Not in site.json: listed there it would join the forms, the menus and the search data. */
  modelTest: { from: number; includes: string[]; turnaround: string };
  extras: Record<(typeof PRICED)[number], number>;
  /** Digitals and Portraits in one visit: the dollars `off` the two prices, and how many `digitals` it comes with. */
  together: { off: number; digitals: number };
  /** The extras each session offers, in the order it lists them. None for a session not here. */
  offers: Record<string, ExtraKey[]>;
  /** One way from downtown San Jose: free to `free` miles, `near` dollars to `nearMiles`, `far` to `farMiles`, then by quote. */
  travel: { free: number; nearMiles: number; near: number; farMiles: number; far: number };
};

const { fail, str } = contentChecks(RATES_PATH);
const obj = (v: unknown, path: string) => (isRecord(v) ? v : fail(path, "an object", v));
/** Whole and above zero: a price of 0 would book a session for nothing. */
const whole = (v: unknown, path: string): number =>
  typeof v === "number" && Number.isInteger(v) && v > 0 ? v : fail(path, "a whole number above 0", v);
const each = <K extends string>(keys: readonly K[], v: unknown, path: string) => {
  const o = obj(v, path);
  return Object.fromEntries(keys.map((k) => [k, whole(o[k], `${path}.${k}`)])) as Record<K, number>;
};
const list = (v: unknown, path: string) => (Array.isArray(v) ? v.map((x, i) => str(x, `${path}[${i}]`)) : fail(path, "an array", v));

export function parseRates(v: unknown): Rates {
  const o = obj(v, "the file");
  const m = obj(o.modelTest, "modelTest");
  const travel = each(["free", "nearMiles", "near", "farMiles", "far"], o.travel, "travel");
  if (!(travel.free < travel.nearMiles && travel.nearMiles < travel.farMiles)) fail("travel", "steps that go farther each time", travel);
  const modelTest = {
    from: whole(m.from, "modelTest.from"),
    includes: list(m.includes, "modelTest.includes"),
    turnaround: str(m.turnaround, "modelTest.turnaround"),
  };
  const deposits = each(PAID, o.deposits, "deposits");
  if (deposits["model-test"] > modelTest.from) fail("deposits.model-test", "no more than its price", deposits["model-test"]);
  return {
    deposits,
    modelTest,
    extras: each(PRICED, o.extras, "extras"),
    together: each(["off", "digitals"], o.together, "together"),
    offers: Object.fromEntries(
      Object.entries(obj(o.offers, "offers")).map(([slug, xs]) => [
        slug,
        list(xs, `offers.${slug}`).map((x) =>
          (EXTRAS as readonly string[]).includes(x) ? (x as ExtraKey) : fail(`offers.${slug}`, EXTRAS.join(" or "), x),
        ),
      ]),
    ),
    travel,
  };
}

export const RATES: Rates = parseRates(raw);

/** Why a session's price cannot go on the site, or null when it can. Null is by quote; a price equal to the deposit leaves
    nothing due and is allowed. The site editor and the build (`lib/content.ts`) both ask this. */
export function priceProblem(slug: string, price: unknown): string | null {
  if (price === null) return null;
  if (typeof price !== "number" || !Number.isInteger(price) || price <= 0) return "Use whole dollars above 0, or leave it empty.";
  // The site's "studio-digitals" books as "digitals"; every other session keeps its slug.
  const deposit = RATES.deposits[(slug === "studio-digitals" ? "digitals" : slug) as PaidSlug];
  return deposit && price < deposit ? `Below its $${deposit} deposit. Use $${deposit} or more.` : null;
}
