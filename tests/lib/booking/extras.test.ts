import { describe, expect, it } from "vitest";
import { cleanExtras, extraWords, extrasTotal, lostExtras, offersOf, owedOn, ruleFor } from "@/lib/booking/extras";
import { EVENTS } from "@/lib/booking/rules";

describe("extras", () => {
  it("keeps what the session offers, in its own order, and drops the rest without an error", () => {
    expect(cleanExtras("portraits", "rush,time")).toBe("time,rush");
    expect(cleanExtras("portraits", "second,rush")).toBe("rush");
    for (const bad of [undefined, null, 5, {}, "", "nope", "time:2", "__proto__"]) expect(cleanExtras("portraits", bad)).toBe("");
    for (const slug of ["digitals", "model-test", "wedding-call", "constructor", "__proto__"]) {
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
    expect(extrasTotal("portraits", "time,rush")).toBe(250);
    expect(extrasTotal("graduation", "second,time,rush")).toBe(350);
    expect(extraWords("graduation", "second,time")).toEqual(["second graduate", "30 more minutes for a third outfit"]);
    expect(extraWords("headshots", "time")).toEqual(["30 more minutes for one more look"]);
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
    expect(owedOn({ slug: "portraits", extras: "rush", total: 700, deposit: 250 })).toEqual({
      added: ["photos in 48 hours"],
      due: 450,
    });
    expect(owedOn({ slug: "portraits", extras: "rush", total: 700, deposit: 600, paidInFull: "gift" })).toMatchObject({ due: 100 });
    expect(owedOn({ slug: "portraits", total: 600, deposit: 600, paidInFull: "gift" })).toEqual({ due: 0 });
    expect(owedOn({ slug: "portraits", deposit: 250 })).toEqual({});
  });

  it("tells me when a booking did not keep what was picked", () => {
    expect(lostExtras("portraits", "time,rush", undefined)).toEqual([
      "NOT SAVED, add by hand: 30 more minutes for a third look, photos in 48 hours, $250.",
    ]);
    expect(lostExtras("portraits", "rush", "rush")).toEqual([]);
    expect(lostExtras("portraits", undefined, undefined)).toEqual([]);
  });
});
