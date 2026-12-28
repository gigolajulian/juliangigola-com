/* ── every rate on one list ───────────────────────────────────────
 * What the desk's Rates page shows: the public ones as this build has them (`content/site.json`, `content/rates.json`), and
 * what each place on the site and the desk says of them. Private ones are `Rate` in own.ts, sealed, and join on the page.
 * Client-safe: no server imports, and nothing here holds a private figure.
 * ─────────────────────────────────────────────────────────────── */
import { LENGTH, photosOf, SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { EXTRA_MINUTES, EXTRA_PRICE, offersOf } from "@/lib/booking/extras";
import { duration } from "@/lib/booking/rules";
import { TRAVEL_FAR, TRAVEL_FAR_MILES, TRAVEL_MILES, TRAVEL_NEAR, TRAVEL_NEAR_MILES } from "@/lib/booking/travel";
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
      "Client gallery": `Includes ${/^\d+/.exec(photos ?? "")?.[0] ?? DEFAULTS.included} photos`,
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
    says: { "Booking page": `Adds ${price}`, "Confirmation email": "On the balance", Invoices: `${price} in the total` },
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
      "Booking page": `More from your gallery for ${usd(DEFAULTS.price)} each`,
      "Confirmation email": `More for ${usd(DEFAULTS.price)} each`,
      "Client gallery": `${usd(DEFAULTS.price)} each`,
    },
  },
  extra("time", `${EXTRA_MINUTES} more minutes`),
  extra("second", "Second graduate"),
  extra("rush", "Photos in 48 hours"),
  travel("near", TRAVEL_NEAR_MILES, TRAVEL_NEAR),
  travel("far", TRAVEL_FAR_MILES, TRAVEL_FAR),
];

/** A private rate as the list shows it. */
export const ownRate = (r: Rate): DeskRate => ({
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
    "Reply drafts": r.reply ? `${r.name}, ${usd(r.price)}` : "Off. Drafts never mention it",
    Invoices: "You type it on the lead",
    Contracts: "You type it on the lead",
  },
});

export type Words = { from: string; text: string };
/** Dollar figures and retouched-photo counts typed by hand in his saved words that match no rate: the old price a template still says. */
export function strays(words: Words[], rates: DeskRate[]): { from: string; said: string }[] {
  const money = new Set(rates.flatMap((r) => [r.price, r.deposit, r.price && r.deposit ? r.price - r.deposit : null]));
  const photos = new Set(rates.map((r) => r.photos));
  return words.flatMap(({ from, text }) => {
    const usds = [...text.matchAll(/\$(\d{1,3}(?:,\d{3})+|\d+)(?!\d)/g)]
      .filter((m) => !money.has(Number(m[1].replaceAll(",", ""))))
      .map((m) => `$${m[1]}`);
    const counts = [...text.matchAll(/\b\d+(?: or more)? (?:retouched|edited) photos\b/g)].map((m) => m[0]).filter((x) => !photos.has(x));
    return [...new Set([...usds, ...counts])].map((said) => ({ from, said }));
  });
}
