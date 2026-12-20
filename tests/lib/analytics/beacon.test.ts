import { describe, expect, it } from "vitest";
import { BOT_UA, MAX_CLICKS, MAX_EVENTS, parseBeacon, placeOf } from "@/lib/analytics/beacon";

/* What the click-and-scroll beacon may carry (`lib/analytics/beacon.ts`). */

const ok = { p: "/portfolio", v: true, d: 0.5, dev: "desktop", c: [[0.2, 1.5, "See the work"]] };

describe("parseBeacon", () => {
  it("passes a well formed beacon through", () => {
    expect(parseBeacon(ok)).toEqual(ok);
  });

  it("refuses admin and api pages, bad paths and bad fields", () => {
    expect(parseBeacon({ ...ok, p: "/admin" })).toBeNull();
    expect(parseBeacon({ ...ok, p: "/api/beacon" })).toBeNull();
    expect(parseBeacon({ ...ok, p: "portfolio" })).toBeNull();
    expect(parseBeacon({ ...ok, p: "/a b" })).toBeNull();
    expect(parseBeacon({ ...ok, d: 1.2 })).toBeNull();
    expect(parseBeacon({ ...ok, v: "yes" })).toBeNull();
    expect(parseBeacon({ ...ok, dev: "watch" })).toBeNull();
    expect(parseBeacon({ ...ok, c: Array(MAX_CLICKS + 1).fill([0, 0, "x"]) })).toBeNull();
    expect(parseBeacon(null)).toBeNull();
  });

  it("keeps an /administration page, which is not /admin", () => {
    expect(parseBeacon({ ...ok, p: "/administration" })).not.toBeNull();
  });

  it("drops malformed clicks and cuts labels to 40 characters", () => {
    const b = parseBeacon({ ...ok, c: [[2, 0, "off the window"], [0.1, 0.1, "x".repeat(60)], "junk"] })!;
    expect(b.c).toEqual([[0.1, 0.1, "x".repeat(40)]]);
  });

  it("keeps the first touch: a known bucket, its utm tags cleaned, the session start flag", () => {
    expect(parseBeacon({ ...ok, s: "ig", um: "Bio", uc: "x".repeat(60), ns: 1 })).toEqual({ ...ok, s: "ig", um: "bio", uc: "x".repeat(40), ns: 1 });
    expect(parseBeacon({ ...ok, s: "ig", ns: 2, um: 3 })).toEqual({ ...ok, s: "ig", um: "", uc: "" });
    // No bucket, no touch: the tags and the flag are dropped with it.
    expect(parseBeacon({ ...ok, s: "facebook", um: "bio", ns: 1 })).toEqual(ok);
  });

  it("keeps the funnel steps it knows and drops the rest", () => {
    const b = parseBeacon({ ...ok, e: [["book", "portraits"], ["paid", ""], ["hack", "x"], ["time", "Not A Slug"], ["pay", 3], "junk"] })!;
    expect(b.e).toEqual([
      ["book", "portraits"],
      ["paid", ""],
    ]);
    expect(parseBeacon({ ...ok, e: "book" })!.e).toBeUndefined();
    expect(parseBeacon({ ...ok, e: Array(30).fill(["book", ""]) })!.e).toHaveLength(MAX_EVENTS);
  });
});

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";

describe("placeOf", () => {
  it("takes country, city and region from Cloudflare's geo for a real visitor", () => {
    expect(placeOf({ country: "us", city: "San Jose", region: "California", postalCode: "95112", latitude: "37.3" } as never, SAFARI)).toEqual(["US", "San Jose", "California"]);
    expect(placeOf({ country: "IR" }, SAFARI)).toEqual(["IR", "", ""]);
    expect(placeOf({ country: "US", city: "x".repeat(80) }, SAFARI)![1]).toHaveLength(40);
  });

  it("is null with no geo (local dev), an unknown or Tor country, or a malformed one", () => {
    for (const cf of [undefined, {}, { country: "XX" }, { country: "T1" }, { country: "USA" }, { country: 5 }]) expect(placeOf(cf, SAFARI)).toBeNull();
  });

  it("is null for a bot, a tool or no user agent", () => {
    for (const ua of ["Googlebot/2.1", "HeadlessChrome/120", "curl/8", "python-requests/2", "meta-externalagent/1.1", "", null]) {
      expect(placeOf({ country: "US", city: "Austin" }, ua)).toBeNull();
    }
    expect(BOT_UA.test(SAFARI)).toBe(false);
  });
});
