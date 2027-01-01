/* ── every rate on one list ───────────────────────────────────────
 * What the desk's Rates page shows: the public ones as this build has them (`content/site.json`, `content/rates.json`), and
 * what each place on the site and the desk says of them. Private ones are `Rate` in own.ts, sealed, and join on the page.
 * Client-safe: no server imports, and nothing here holds a private figure.
 * ─────────────────────────────────────────────────────────────── */
import { LENGTH, photosOf, SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { ANSWERS_SEP } from "@/lib/booking/call-questions";
import { depositWith, EXTRA_MINUTES, EXTRA_PRICE, minutesOfExtra, MODEL_TEST_PHOTOS, offersOf, PAIRS } from "@/lib/booking/extras";
import { duration } from "@/lib/booking/rules";
import { TRAVEL_FAR, TRAVEL_FAR_MILES, TRAVEL_MILES, TRAVEL_NEAR, TRAVEL_NEAR_MILES, TRAVEL_SETUP } from "@/lib/booking/travel";
import { CONTENT } from "@/lib/content";
import { depositFor } from "@/lib/leads/deposit-terms";
import type { Rate } from "@/lib/leads/own";
import { DEFAULTS } from "@/lib/proofs/proof-model";

export const PLACES = ["Booking page", "Confirmation email", "Client gallery", "Reply drafts", "Invoices", "Contracts"] as const;
export type Place = (typeof PLACES)[number];
/** What a place says of a rate; one left out never shows it. */
type Says = Partial<Record<Place, string>>;

export type DeskRate = {
  id: string;
  group: "Sessions" | "Extras" | "Travel" | "Only you";
  name: string;
  /** One quiet line under the name. */
  sub: string;
  /** Dollars; null is by quote. */
  price: number | null;
  deposit?: number;
  photos?: string;
  length?: string;
  back?: string;
  includes?: string[];
  says: Says;
};

export const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const join = (...x: (string | undefined | false)[]) => x.filter(Boolean).join(", ");
const DIGITALS = "studio-digitals";

function session(slug: SessionSlug): DeskRate {
  const s = SESSIONS[slug];
  const length = duration(LENGTH[slug]);
  const base = { id: slug, group: "Sessions" as const, name: s.name, price: s.from, length, back: s.turnaround, includes: s.includes };
  if (s.from === null)
    return {
      ...base,
      sub: join(length),
      says: {
        "Booking page": "By quote, with a call",
        "Client gallery": "You type the count from the quote",
        "Reply drafts": "By quote. Offers a short call",
        Invoices: "The quote on the lead",
        Contracts: "The quote on the lead",
      },
    };
  const price = usd(s.from);
  const dep = depositFor(s.cal!.split("/")[1]);
  const photos = slug === DIGITALS ? undefined : photosOf(slug);
  return {
    ...base,
    sub: join(photos ?? "Unretouched, no set count", length),
    deposit: dep,
    photos,
    says: {
      "Booking page": `${join(price, photos)}. ${usd(dep)} deposit`,
      "Confirmation email": `${usd(dep)} paid, ${usd(s.from - dep)} due after the shoot`,
      "Client gallery": `Includes ${/^\d+/.exec(photos ?? "")?.[0] ?? DEFAULTS.included} photos, on new bookings`,
      // The drafts read the sessions in site.json, and the model test is not one of them.
      ...(CONTENT.sessions.some((x) => x.slug === slug) ? { "Reply drafts": `${price}, ${usd(dep)} deposit` } : {}),
      Invoices: `${price}, less the ${usd(dep)} deposit`,
      Contracts: `Total ${price}, deposit ${usd(dep)}`,
    },
  };
}

const extra = (id: keyof typeof EXTRA_PRICE, name: string): DeskRate => {
  const on = Object.values(SESSIONS).filter((s) => s.paid && offersOf(s.cal!.split("/")[1]).includes(id));
  const price = usd(EXTRA_PRICE[id]);
  return {
    id,
    group: "Extras",
    name,
    sub: `With ${on.map((s) => s.name).join(", ")}`,
    price: EXTRA_PRICE[id],
    says: {
      "Booking page": `Adds ${price}`,
      "Confirmation email": "On the balance",
      Invoices: `${price} in the total`,
      Contracts: "In the total",
    },
  };
};
const travel = (id: string, far: number, fee: number): DeskRate => ({
  id,
  group: "Travel",
  name: `Up to ${far} miles`,
  sub: "One way from downtown San Jose",
  price: fee,
  says: { "Booking page": `Adds ${usd(fee)}`, "Confirmation email": "Says travel is added", Invoices: "You add it as a line" },
});

export const FREE_MILES = TRAVEL_MILES;
export const FAR_MILES = TRAVEL_FAR_MILES;
/** The public rates, as this build of the site has them. */
export const SITE_RATES: DeskRate[] = [
  ...(["portraits", "headshots", "graduation", "model-test", DIGITALS, "weddings"] as const).map(session),
  {
    id: "photo",
    group: "Extras",
    name: "Extra gallery photo",
    sub: "Each, sold in the gallery only",
    price: DEFAULTS.price,
    says: {
      "Booking page": `More for ${usd(DEFAULTS.price)} each, where a count is promised`,
      "Confirmation email": `More for ${usd(DEFAULTS.price)} each, where a count is promised`,
      "Client gallery": `${usd(DEFAULTS.price)} each, on new bookings`,
    },
  },
  extra("time", `${EXTRA_MINUTES} more minutes`),
  extra("second", "Second graduate"),
  extra("rush", "Photos in 48 hours"),
  extra("tether", "Live display (tethering)"),
  {
    ...extra("editorial", "Portraits, same visit"),
    // Portraits' own length and photos, and its price less the discount. The one extra that changes the deposit.
    sub: join(`With ${SESSIONS[DIGITALS].name}`, photosOf("portraits"), `${minutesOfExtra("editorial")} more minutes`),
    says: {
      "Booking page": `Adds ${usd(EXTRA_PRICE.editorial)}. ${usd(depositWith("digitals", "editorial"))} deposit, half of the total`,
      "Confirmation email": "Half of the total paid, half due after the shoot",
      "Client gallery": `Includes ${photosOf("portraits")}, on new bookings`,
      "Reply drafts": `Adds ${usd(EXTRA_PRICE.editorial)}, deposit half of the total`,
      Invoices: `${usd(EXTRA_PRICE.editorial)} in the total`,
      Contracts: "In the total",
    },
  },
  {
    ...extra("modeltest", "Model test, same visit"),
    // The model test's hour with the pair's own count of photos, and its price less the discount. Changes the deposit too.
    sub: join(`With ${SESSIONS[DIGITALS].name}`, MODEL_TEST_PHOTOS, `${minutesOfExtra("modeltest")} more minutes`),
    photos: MODEL_TEST_PHOTOS,
    says: {
      "Booking page": `Adds ${usd(EXTRA_PRICE.modeltest)}. ${usd(depositWith("digitals", "modeltest"))} deposit, half of the total`,
      "Confirmation email": "Half of the total paid, half due after the shoot",
      "Client gallery": `Includes ${MODEL_TEST_PHOTOS}, on new bookings`,
      "Reply drafts": `Adds ${usd(EXTRA_PRICE.modeltest)}, deposit half of the total`,
      Invoices: `${usd(EXTRA_PRICE.modeltest)} in the total`,
      Contracts: "In the total",
    },
  },
  travel("near", TRAVEL_NEAR_MILES, TRAVEL_NEAR),
  travel("far", TRAVEL_FAR_MILES, TRAVEL_FAR),
  {
    id: "setup",
    group: "Travel",
    name: "Studio set away from mine",
    sub: "My lights and a seamless in a rented studio or a client's room, on top of travel",
    price: TRAVEL_SETUP,
    says: { "Booking page": `Adds ${usd(TRAVEL_SETUP)}`, "Reply drafts": `Adds ${usd(TRAVEL_SETUP)}`, Invoices: "You add it as a line" },
  },
];

/** A session however it is written: "Portraits", "portrait session" and "model-test" by one word each. Not `shootTag`: that also
    reads "graduation portraits" as Portraits. */
export const sessionWord = (kind = "") =>
  kind
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, " ")
    .replace(/ (session|shoot|photos)$/, "")
    .replace(/s$/, "");
/** The public rate of a lead's kind: a slug, an event slug ("digitals") or a service page's name ("Portraits"). */
export const siteRateOf = (kind = ""): DeskRate | undefined => {
  const k = sessionWord(kind);
  return k ? SITE_RATES.find((r) => r.group === "Sessions" && [r.id, r.name, r.id === DIGITALS ? "digitals" : ""].some((x) => sessionWord(x) === k)) : undefined;
};

/** What a digitals visit booked with Portraits is called on a paper, and the photos it comes with. */
export const BOTH = { name: `${SESSIONS[DIGITALS].name} and portraits`, photos: photosOf("portraits"), length: duration(LENGTH[DIGITALS] + minutesOfExtra("editorial")) };
/** The same for a digitals visit booked with a model test. */
export const TEST_BOTH = {
  name: `${SESSIONS[DIGITALS].name} and model test`,
  photos: MODEL_TEST_PHOTOS,
  length: duration(LENGTH[DIGITALS] + minutesOfExtra("modeltest")),
};
/** The added session a booking's line on the log (`recordBooking`) names, as a paper calls it, or undefined. */
export const pairPaper = (note = "") => {
  const said = note.split(ANSWERS_SEP).slice(1).join(" ");
  return /\bportraits in the same visit\b/i.test(said) ? BOTH : /\bmodel test in the same visit\b/i.test(said) ? TEST_BOTH : undefined;
};
/** The pair of the lead's last standing booking, if it is a digitals visit with Portraits or a model test. */
export const bookedBoth = (l: { kind?: string; events?: { kind: string; ref?: string; note?: string }[] }) => {
  const off = new Set((l.events ?? []).filter((e) => e.kind === "cancel").map((e) => e.ref));
  const last = l.events?.findLast((e) => e.kind === "booking" && !off.has(`cancel:${e.ref}`));
  return siteRateOf(l.kind)?.id === DIGITALS ? pairPaper(last?.note) : undefined;
};

/** A private rate as the list shows it. `room`: a reply draft has room for it. */
export const ownRate = (r: Rate, room = true): DeskRate => ({
  id: r.id,
  group: "Only you",
  name: r.name,
  sub: join(r.photos, r.length),
  price: r.price,
  deposit: r.deposit,
  photos: r.photos,
  length: r.length,
  back: r.back,
  says: {
    "Reply drafts": !r.reply
      ? "Off. Drafts are not given it"
      : !r.name.trim() || !r.price
        ? "Name and price it first"
        : room
          ? `${r.name}, ${usd(r.price)}`
          : "On, but a draft has no room for it. Turn another off",
    Invoices: "You type it on the lead",
    Contracts: "You type it on the lead",
  },
});

export type Words = { from: string; text: string };
const NAMES: Partial<Record<string, RegExp>> = {
  portraits: /\bportraits?\b/i,
  headshots: /\bheadshots?\b/i,
  graduation: /\bgrad(?:uation|uates?|s)?\b/i,
  "model-test": /\bmodel tests?\b/i,
  [DIGITALS]: /\bdigitals\b/i,
  weddings: /\bweddings?\b/i,
  editorial: /\bsame visit\b/i,
};
const FIGURE =
  /\$\s?(\d+(?:,\d{3})*(?:\.\d+)?)(k\b)?(?:(?:\s?[-\u2013]\s?\$?|\s?to\s?\$)(\d+(?:,\d{3})*(?:\.\d+)?)(k\b)?)?|\b(\d+(?:,\d{3})*(?:\.\d+)?)\s?(?:dollars|usd)\b/gi;
const COUNT = /\b(\d+)(?: or more)?((?: (?:retouched|edited|final))*) (?:photos|images|pictures)\b/gi;
const dollars = (n?: string, k?: string) => (n ? [Number(n.replaceAll(",", "")) * (k ? 1000 : 1)] : []);
/** Prices and photo counts typed by hand in his saved words that match no rate: the old price a template still says. A sentence that
    names a rate is held to that rate, the extras and travel; one that names none, to every rate. Portraits at that price go with
    digitals only, so their price and what the two cost together are no answer for another session. */
export function strays(words: Words[], rates: DeskRate[]): { from: string; said: string }[] {
  return words.flatMap(({ from, text }) => {
    const odd = text.split(/\n|(?<=[.?!])\s+/).flatMap((line) => {
      const named = rates.filter(
        (r) => NAMES[r.id]?.test(line) || (r.group === "Only you" && line.toLowerCase().includes(r.name.toLowerCase())),
      );
      const paired = (id: string) => (PAIRS as readonly string[]).includes(id);
      const both = !named.length || named.some((r) => r.id === DIGITALS || paired(r.id));
      const held = named.length
        ? [...named, ...rates.filter((r) => (r.group === "Extras" && (both || !paired(r.id))) || r.group === "Travel")]
        : rates;
      const money = new Set(held.flatMap((r) => [r.price, r.deposit, r.price && r.deposit ? r.price - r.deposit : null]));
      if (both)
        PAIRS.forEach((k) => [depositWith("digitals", k), (SESSIONS[DIGITALS].from ?? 0) + EXTRA_PRICE[k]].forEach((n) => money.add(n)));
      const counts = new Set(held.flatMap((r) => (r.photos && /\d/.test(r.photos) ? [parseInt(r.photos, 10)] : [])));
      return [
        ...[...line.matchAll(FIGURE)]
          .flatMap((m) => [...dollars(m[1], m[2]), ...dollars(m[3], m[4]), ...dollars(m[5])])
          .filter((n) => !money.has(n))
          .map(usd),
        // "3 photos you like" is no promise: without a rate's name or "retouched" beside it, a count is left alone.
        ...[...line.matchAll(COUNT)].filter((m) => counts.size && (named.length || m[2]) && !counts.has(Number(m[1]))).map((m) => m[0]),
      ];
    });
    return [...new Set(odd)].map((said) => ({ from, said }));
  });
}
/** The setting that says one of these is fine as it is. */
export const fineId = (o: { from: string; said: string }) =>
  `fine-${[...`${o.from}|${o.said}`].reduce((h, c) => (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0, 5381).toString(36)}`;
