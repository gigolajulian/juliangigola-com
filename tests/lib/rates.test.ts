import { describe, expect, it } from "vitest";
import raw from "../../content/rates.json";
import { photosOf, SESSIONS } from "@/lib/booking/catalog";
import { CONTENT } from "@/lib/content";
import { depositFor } from "@/lib/leads/deposit-terms";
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
    expect(but((r) => (r.together.off = 0))).toThrow("together.off");
  });
  it("refuses travel steps out of order, an extra it does not know, and a deposit above the price", () => {
    expect(but((r) => (r.travel.nearMiles = 90))).toThrow("travel");
    expect(but((r) => r.offers.portraits.push("album"))).toThrow("offers.portraits");
    expect(but((r) => (r.deposits["model-test"] = r.modelTest.from + 1))).toThrow("deposits.model-test");
  });
});

describe("deposits", () => {
  it("are never more than the session costs", () => {
    const paid = Object.values(SESSIONS).filter((s) => s.paid);
    expect(paid).toHaveLength(5);
    for (const s of paid) expect(depositFor(s.cal!.split("/")[1]), s.slug).toBeLessThanOrEqual(s.from!);
  });
  it("a session with no photo count is an error, not a gap in a sentence", () => {
    expect(() => photosOf("studio-digitals")).toThrow("studio-digitals");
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
