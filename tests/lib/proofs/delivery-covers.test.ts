import { describe, expect, it } from "vitest";
import { cleanSettings, deliveryView, withCovers, type Proof } from "@/lib/proofs/proof-model";

/* Model covers (Julian's pick sheet, 2026-11-30): per model, a cover and the next three go first on its card and page. */

const f = (id: string, model: string | null, top = false) => ({ id, model, top });
const finals = [f("a1", "01"), f("b1", "02"), f("a2", "01"), f("a3", "01", true), f("b2", "02"), f("a4", "01"), f("a5", "01")];

describe("withCovers", () => {
  it("puts a model's picks first in its own slots, the first starred, other models untouched", () => {
    const out = withCovers(finals, { "01": ["a5", "a2", "zz", "b1"] });
    expect(out.map((x) => x.id)).toEqual(["a5", "b1", "a2", "a1", "b2", "a3", "a4"]);
    expect(out.filter((x) => x.top).map((x) => x.id)).toEqual(["a5", "a3"]);
    expect(out[1]).toBe(finals[1]);
  });
  it("leaves the order alone with no picks, or none that exist", () => {
    expect(withCovers(finals)).toBe(finals);
    expect(withCovers(finals, { "09": ["a1"], "01": ["nope"] })).toEqual(finals);
  });
});

describe("cleanSettings covers", () => {
  it("keeps up to four unique frame ids per model and clears on null or empty", () => {
    expect(cleanSettings({ covers: { "01": ["a", "a", "b", "c", "d", "e"], "02": "x", "03": [1, "bad id"] } }).covers).toEqual({
      "01": ["a", "b", "c", "d"],
    });
    expect("covers" in cleanSettings({ covers: null })).toBe(true);
    expect(cleanSettings({ covers: {} }).covers).toBeUndefined();
    expect("covers" in cleanSettings({ name: "x" })).toBe(false);
  });
});

describe("stars", () => {
  it("keeps unique frame ids, clears on null or empty", () => {
    expect(cleanSettings({ stars: ["a", "a", "b", 3, "bad id"] }).stars).toEqual(["a", "b"]);
    expect(cleanSettings({ stars: [] }).stars).toBeUndefined();
    expect("stars" in cleanSettings({ stars: null })).toBe(true);
  });
  it("star finals on top of Lightroom's, and a model's first pick stays its card cover", () => {
    const fin = (id: string, model: string, top = false) => ({ id, file: id, w: 1, h: 1, bytes: 1, crc: 1, model, top });
    const p = { finals: [fin("a1", "01", true), fin("a2", "01"), fin("b1", "02"), fin("b2", "02")], stars: ["a2", "b2"], covers: { "02": ["b1"] } } as unknown as Proof;
    const v = deliveryView(p);
    expect(v.finals.filter((f) => f.top).map((f) => f.id)).toEqual(["a1", "a2", "b1", "b2"]);
  });
});
