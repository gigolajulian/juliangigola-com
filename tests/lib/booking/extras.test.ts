import { describe, expect, it, vi } from "vitest";
import {
  atClient,
  atStudio,
  cleanExtras,
  depositWith,
  extraWords,
  extrasAt,
  extrasTotal,
  giftDeposit,
  keptExtras,
  longerBy,
  lostExtras,
  offersOf,
  owedOn,
  pairOf,
  plusTravel,
  promises,
  ruleFor,
} from "@/lib/booking/extras";
import { EVENTS } from "@/lib/booking/rules";
import { ADDED, DEPOSITS, EXTRAS, half, PRICES, TEST_ADDED, TEST_PHOTOS, TEST_TOGETHER, TOGETHER } from "@/tests/prices";

describe("extras", () => {
  it("keeps what the session offers, in its own order, and drops the rest without an error", () => {
    expect(cleanExtras("portraits", "rush,time")).toBe("time,rush");
    expect(cleanExtras("portraits", "second,rush")).toBe("rush");
    for (const bad of [undefined, null, 5, {}, "", "nope", "time:2", "__proto__"]) expect(cleanExtras("portraits", bad)).toBe("");
    expect(offersOf("digitals")).toEqual(["editorial", "modeltest"]);
    expect(cleanExtras("digitals", "second,time,rush")).toBe("");
    for (const slug of ["model-test", "wedding-call", "constructor", "__proto__"]) {
      expect(offersOf(slug)).toEqual([]);
      expect(cleanExtras(slug, "second,time,rush")).toBe("");
    }
  });

  it("sells no extra photos: those are in the gallery", () => {
    for (const slug of ["portraits", "headshots", "graduation", "model-test", "digitals"]) {
      expect(offersOf(slug)).not.toContain("photo");
      expect(cleanExtras(slug, "photo,photo:2")).toBe("");
    }
  });

  it("adds up at Julian's prices", () => {
    expect(extrasTotal("portraits", "time,rush")).toBe(EXTRAS.time + EXTRAS.rush);
    expect(extrasTotal("graduation", "second,time,rush")).toBe(EXTRAS.second + EXTRAS.time + EXTRAS.rush);
    expect(extraWords("graduation", "second,time")).toEqual(["second graduate", "30 more minutes for a third outfit"]);
    expect(extraWords("headshots", "time")).toEqual(["30 more minutes for one more look"]);
  });

  it("sells the backdrop at the client's own place only, half of it in the deposit", () => {
    for (const slug of ["portraits", "headshots"] as const) {
      expect(extrasTotal(slug, "backdrop")).toBe(EXTRAS.backdrop);
      expect(depositWith(slug, "backdrop")).toBe(half(PRICES[slug] + EXTRAS.backdrop));
    }
    expect(extraWords("headshots", "backdrop")).toEqual(["studio backdrop on location"]);
    expect(cleanExtras("graduation", "backdrop")).toBe("");
    for (const where of ["Your location: Palo Alto", "Your location", "On location: 1 Main St"]) {
      expect(atClient(where)).toBe(true);
      expect(extrasAt("portraits", "rush,backdrop", where)).toBe("backdrop,rush");
    }
    for (const where of [undefined, "", "Studio", "Outdoor: Your location", "Outdoor: On location, Main St", "In studio"])
      expect(extrasAt("portraits", "rush,backdrop", where), String(where)).toBe("rush");
  });

  it("reads a studio the client rents as their place, never as mine", () => {
    for (const where of ["Studio", "In studio", "Studio in San Jose."]) expect([atStudio(where), plusTravel(where)]).toEqual([true, ""]);
    for (const where of ["Your location: Rented studio, Oakland", "On location: My studio", "Outdoor: by the studio", "On campus: Studio Theatre"])
      expect([atStudio(where), plusTravel(where)]).toEqual([false, ", plus any travel"]);
    expect([atStudio(undefined), plusTravel(undefined)]).toEqual([false, ""]);
  });

  it("lengthens the session by the half hour, and leaves the rule itself alone", () => {
    const was = EVENTS.portraits.length;
    expect(ruleFor("portraits", "time")!.length).toBe(was + 30);
    expect(ruleFor("portraits", "rush")).toBe(EVENTS.portraits);
    expect(ruleFor("digitals", "time")).toBe(EVENTS.digitals);
    expect(EVENTS.portraits.length).toBe(was);
    expect(ruleFor("nope", "time")).toBeUndefined();
  });

  it("says what is left: the total less the deposit, the extras alone on a full gift, nothing for an old booking", () => {
    const [price, deposit] = [PRICES.portraits, DEPOSITS.portraits];
    const total = price + EXTRAS.rush;
    expect(owedOn({ slug: "portraits", extras: "rush", total, deposit })).toEqual({
      added: ["photos in 48 hours"],
      due: total - deposit,
    });
    expect(owedOn({ slug: "portraits", extras: "rush", total, deposit: price, paidInFull: "gift" })).toMatchObject({ due: EXTRAS.rush });
    expect(owedOn({ slug: "portraits", total: price, deposit: price, paidInFull: "gift" })).toEqual({ due: 0 });
    expect(owedOn({ slug: "portraits", deposit })).toEqual({});
  });

  it("tells me when a booking did not keep what was picked", () => {
    expect(lostExtras("portraits", "time,rush", undefined)).toEqual([
      `NOT SAVED, add by hand: 30 more minutes for a third look, photos in 48 hours, $${EXTRAS.time + EXTRAS.rush}.`,
    ]);
    expect(lostExtras("portraits", "rush", "rush")).toEqual([]);
    expect(lostExtras("portraits", undefined, undefined)).toEqual([]);
  });

  it("adds Portraits to digitals: the price less the discount, an hour, and a deposit of half", () => {
    const total = TOGETHER;
    expect(extrasTotal("digitals", "editorial")).toBe(ADDED);
    expect(ruleFor("digitals", "editorial")!.length).toBe(EVENTS.digitals.length + EVENTS.portraits.length);
    expect(depositWith("digitals", "editorial")).toBe(total / 2);
    expect(depositWith("digitals")).toBe(DEPOSITS.digitals);
    expect(depositWith("graduation", "second,time,rush")).toBe(half(PRICES.graduation + EXTRAS.second + EXTRAS.time + EXTRAS.rush));
  });

  it("takes half of the total with every extra on every session, in any mix, and counts none twice", () => {
    for (const slug of ["portraits", "headshots", "graduation", "digitals", "model-test"] as const) {
      const sold = offersOf(slug);
      for (let mix = 0; mix < 2 ** sold.length; mix++) {
        const raw = sold.filter((_, i) => mix & (2 ** i)).join(",");
        expect(depositWith(slug, raw), `${slug} ${raw}`).toBe(half(PRICES[slug] + extrasTotal(slug, raw)));
      }
      expect(depositWith(slug, "nope,time:2")).toBe(DEPOSITS[slug]);
    }
  });

  it("is the sum Julian gave, 2027-01-02", () => {
    expect([depositWith("portraits"), depositWith("portraits", "backdrop"), depositWith("portraits", "tether"), depositWith("headshots", "backdrop")]).toEqual([300, 375, 350, 275]);
  });

  it("leaves a gift code the session's own deposit, and a pair's half to reach", () => {
    expect(giftDeposit("portraits", "backdrop,rush")).toBe(DEPOSITS.portraits);
    expect(giftDeposit("digitals", "editorial")).toBe(TOGETHER / 2);
  });

  it("adds a model test to digitals: its price less the discount, an hour, a deposit of half, and the pair's photos", () => {
    expect(extrasTotal("digitals", "modeltest")).toBe(TEST_ADDED);
    expect(ruleFor("digitals", "modeltest")!.length).toBe(EVENTS.digitals.length + EVENTS["model-test"].length);
    expect(depositWith("digitals", "modeltest")).toBe(TEST_TOGETHER / 2);
    expect(promises("digitals", "modeltest")).toContain(`${TEST_PHOTOS} retouched photos`);
    expect(promises("digitals", "modeltest").join()).not.toMatch(/\b5 retouched/);
    expect(extraWords("digitals", "modeltest")).toEqual(["model test in the same visit"]);
  });

  it("keeps one added session to a visit, never both, whatever the request says", () => {
    for (const raw of ["editorial,modeltest", "modeltest,editorial"]) {
      expect(cleanExtras("digitals", raw)).toBe("editorial");
      expect(pairOf("digitals", raw)).toBe("editorial");
      expect(extrasTotal("digitals", raw)).toBe(ADDED);
      expect(depositWith("digitals", raw)).toBe(TOGETHER / 2);
    }
    expect(pairOf("digitals", "modeltest")).toBe("modeltest");
    expect(pairOf("digitals", "")).toBeUndefined();
    expect(cleanExtras("portraits", "modeltest")).toBe("");
    // the longer of the two, not both added up
    expect(longerBy("digitals")).toBe(EVENTS.portraits.length);
  });

  it("with no price on Portraits, sells the visit no more and keeps the one already booked", async () => {
    const site = (await import("@/content/site.json")).default;
    vi.resetModules();
    vi.doMock("@/content/site.json", () => ({
      default: { ...site, sessions: site.sessions.map((s) => (s.slug === "portraits" ? { ...s, from: null } : s)) },
    }));
    const x = await import("@/lib/booking/extras");
    vi.doUnmock("@/content/site.json");
    expect(x.offersOf("digitals")).toEqual(["modeltest"]);
    expect(x.ruleFor("digitals", "editorial")!.length).toBe(135);
    expect(x.longerBy("digitals")).toBe(90);
    expect(x.extraWords("digitals", "editorial")).toEqual(["portraits in the same visit"]);
  });

  it("knows a booking an older lock Worker made short, and prints no balance below zero for it", () => {
    const start = "2027-01-06T18:00:00.000Z";
    const r = (min: number) => ({ slug: "digitals", extras: "editorial", start, end: new Date(Date.parse(start) + min * 6e4).toISOString() });
    expect(keptExtras(r(135))).toBe("editorial");
    expect(lostExtras("digitals", "editorial", keptExtras(r(45)))).toEqual([
      `NOT SAVED, add by hand: portraits in the same visit, $${ADDED}.`,
    ]);
    expect(owedOn({ ...r(45), total: PRICES.digitals, deposit: 400 }).due).toBeUndefined();
  });
});
