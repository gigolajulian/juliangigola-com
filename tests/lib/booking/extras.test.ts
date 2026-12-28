import { describe, expect, it } from "vitest";
import { cleanExtras, extraWords, extrasTotal, lostExtras, offersOf, owedOn, ruleFor } from "@/lib/booking/extras";
import { EVENTS } from "@/lib/booking/rules";

describe("extras", () => {
  it("keeps what the session offers, in its own order, and drops the rest without an error", () => {
    expect(cleanExtras("portraits", "rush,time,photo:2")).toBe("photo:2,time,rush");
    expect(cleanExtras("portraits", "second,photo:1")).toBe("photo:1");
    expect(cleanExtras("model-test", "time,rush,photo:3")).toBe("photo:3");
    for (const bad of [undefined, null, 5, {}, "", "nope", "photo:0", "photo:-4", "photo:x", "photo:NaN", "__proto__"])
      expect(cleanExtras("portraits", bad)).toBe("");
    expect(cleanExtras("portraits", "photo:9999")).toBe("photo:10");
    expect(cleanExtras("portraits", "photo:Infinity")).toBe("photo:10");
    for (const slug of ["digitals", "wedding-call", "constructor", "__proto__"]) {
      expect(offersOf(slug)).toEqual([]);
      expect(cleanExtras(slug, "photo:2,time")).toBe("");
    }
  });

  it("adds up at Julian's prices", () => {
    expect(extrasTotal("portraits", "photo:2,time,rush")).toBe(350);
    expect(extrasTotal("graduation", "second,photo:1")).toBe(150);
    expect(extraWords("headshots", "photo:1,time")).toEqual(["1 extra retouched photo", "30 more minutes for one more look"]);
  });

  it("lengthens the session by the half hour, and leaves the rule itself alone", () => {
    const was = EVENTS.portraits.length;
    expect(ruleFor("portraits", "time")!.length).toBe(was + 30);
    expect(ruleFor("portraits", "photo:2")).toBe(EVENTS.portraits);
    expect(ruleFor("digitals", "time")).toBe(EVENTS.digitals);
    expect(EVENTS.portraits.length).toBe(was);
    expect(ruleFor("nope", "time")).toBeUndefined();
  });

  it("says what is left: the total less the deposit, the extras alone on a full gift, nothing for an old booking", () => {
    expect(owedOn({ slug: "portraits", extras: "photo:2", total: 700, deposit: 250 })).toEqual({
      added: ["2 extra retouched photos"],
      due: 450,
    });
    expect(owedOn({ slug: "portraits", extras: "photo:2", total: 700, deposit: 600, paidInFull: "gift" })).toMatchObject({ due: 100 });
    expect(owedOn({ slug: "portraits", total: 600, deposit: 600, paidInFull: "gift" })).toEqual({ due: 0 });
    expect(owedOn({ slug: "portraits", deposit: 250 })).toEqual({});
  });

  it("tells me when a booking did not keep what was picked", () => {
    expect(lostExtras("portraits", "photo:2,time", undefined)).toEqual([
      "NOT SAVED, add by hand: 2 extra retouched photos, 30 more minutes for a third look, $250.",
    ]);
    expect(lostExtras("portraits", "photo:2", "photo:2")).toEqual([]);
    expect(lostExtras("portraits", undefined, undefined)).toEqual([]);
  });
});
