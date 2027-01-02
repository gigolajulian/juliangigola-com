import { describe, expect, it } from "vitest";
import raw from "../../content/rates.json";
import { photosOf, SESSIONS } from "@/lib/booking/catalog";
import { CONTENT } from "@/lib/content";
import { DEPOSIT, depositFor } from "@/lib/leads/deposit-terms";
import { EARLY_SHARE, PART_SHARE, refundCents } from "@/lib/booking/rules";
import { halfOf, parseRates, RATES } from "@/lib/rates";

const but = (change: (r: typeof raw) => void) => {
  const r = structuredClone(raw);
  change(r);
  return () => parseRates(r);
};

describe("content/rates.json", () => {
  it("refuses a price that is missing, zero, a fraction or a word", () => {
    for (const bad of [undefined, 0, -5, 99.5, "250"])
      expect(but((r) => Object.assign(r.modelTest, { from: bad }))).toThrow("modelTest.from");
    expect(but((r) => Object.assign(r.extras, { rush: null }))).toThrow("extras.rush");
    expect(but((r) => (r.together.off = 0))).toThrow("together.off");
    expect(but((r) => Object.assign(r.together, { modelTestPhotos: undefined }))).toThrow("together.modelTestPhotos");
  });
  it("refuses travel steps out of order, an extra it does not know, and a price too low to take half of", () => {
    expect(but((r) => (r.travel.nearMiles = 90))).toThrow("travel");
    expect(but((r) => r.offers.portraits.push("album"))).toThrow("offers.portraits");
    expect(but((r) => (r.modelTest.from = 19))).toThrow("modelTest.from");
  });
});

describe("deposits", () => {
  it("are half of each price, as Julian set them on 2026-12-30", () => {
    expect(DEPOSIT).toEqual({ portraits: 300, headshots: 200, graduation: 250, digitals: 150, "model-test": 200 });
    for (const s of Object.values(SESSIONS).filter((x) => x.paid)) expect(depositFor(s.cal!.split("/")[1]), s.slug).toBe(s.from! / 2);
  });
  it("take an odd price in whole dollars, up from the middle, and a refund's share is exact to the cent", () => {
    expect([450, 425, 410, 390, 20, 605].map(halfOf)).toEqual([225, 213, 205, 195, 10, 303]);
    expect([750, 700, 550].map(halfOf)).toEqual([375, 350, 275]);
    for (let p = 20; p < 2000; p += 1) {
      expect(halfOf(p) * 2 - p, String(p)).toBe(p % 2);
      for (const [share, percent] of [[EARLY_SHARE, 90], [PART_SHARE, 70]] as const) expect(refundCents(halfOf(p), share), String(p)).toBe(halfOf(p) * percent);
    }
  });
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
