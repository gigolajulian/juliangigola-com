import { describe, expect, it } from "vitest";
import raw from "../../content/rates.json";
import { photosOf } from "@/lib/booking/catalog";
import { CONTENT } from "@/lib/content";
import { parseRates, RATES } from "@/lib/rates";

const but = (change: (r: typeof raw) => void) => {
  const r = structuredClone(raw);
  change(r);
  return () => parseRates(r);
};

describe("content/rates.json", () => {
  it("refuses a price that is missing, zero, a fraction or a word", () => {
    for (const bad of [undefined, 0, -5, 99.5, "250"])
      expect(but((r) => Object.assign(r.deposits, { portraits: bad }))).toThrow("deposits.portraits");
    expect(but((r) => Object.assign(r.extras, { rush: null }))).toThrow("extras.rush");
  });
  it("refuses travel steps out of order, an extra it does not know, and a deposit above the price", () => {
    expect(but((r) => (r.travel.nearMiles = 90))).toThrow("travel");
    expect(but((r) => r.offers.portraits.push("album"))).toThrow("offers.portraits");
    expect(but((r) => (r.deposits["model-test"] = 500))).toThrow("deposits.model-test");
  });
});

describe("the sessions' own words in content/site.json", () => {
  it("a blurb names the same photos and travel fees as the rate", () => {
    for (const s of CONTENT.sessions) {
      const said = /\d+(?: or more)? \w+ photos/.exec(s.blurb)?.[0];
      if (said) expect(said, s.slug).toBe(photosOf(s.slug as "portraits"));
      for (const [, usd] of s.blurb.matchAll(/\$(\d+)/g)) expect([RATES.travel.near, RATES.travel.far], s.slug).toContain(Number(usd));
    }
  });
});
