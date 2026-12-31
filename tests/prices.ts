/* The public prices as the content files hold them, so a price Julian changes never breaks a test. Read from the files and not
 * through the site's own code (`RATES`, `SESSIONS`, `DEPOSIT`): a test that compares the two still catches that code reading one wrong. */
import rates from "../content/rates.json";
import site from "../content/site.json";

const from = (slug: string) => {
  const price = site.sessions.find((s) => s.slug === slug)?.from;
  if (!price) throw new Error(`content/site.json has no price for ${slug}`);
  return price;
};

export const PRICES = {
  portraits: from("portraits"),
  headshots: from("headshots"),
  graduation: from("graduation"),
  digitals: from("studio-digitals"),
  "model-test": rates.modelTest.from,
};
/** Half of each, in tens. In dollars, by event slug. */
export const DEPOSITS = {
  portraits: Math.round(PRICES.portraits / 20) * 10,
  headshots: Math.round(PRICES.headshots / 20) * 10,
  graduation: Math.round(PRICES.graduation / 20) * 10,
  digitals: Math.round(PRICES.digitals / 20) * 10,
  "model-test": Math.round(PRICES["model-test"] / 20) * 10,
};
/** Digitals and Portraits booked as one visit, and what the Portraits add to it. */
export const TOGETHER = PRICES.digitals + PRICES.portraits - rates.together.off;
export const ADDED = PRICES.portraits - rates.together.off;
/** Digitals and a model test booked as one visit, and what the model test adds to it. */
export const TEST_TOGETHER = PRICES.digitals + PRICES["model-test"] - rates.together.off;
export const TEST_ADDED = PRICES["model-test"] - rates.together.off;
export const TEST_PHOTOS = rates.together.modelTestPhotos;
export const EXTRAS = rates.extras;
export const TRAVEL = rates.travel;
/** A share of a price in dollars, to the cent. */
export const share = (usd: number, percent: number) => Math.round(usd * percent) / 100;
