import { describe, expect, it } from "vitest";
import { cleanSettings, withCovers } from "@/lib/proofs/proof-model";

/* Model covers (Julian's pick sheet, 2026-11-30): per model, a cover and the next three go first on its card and page. */

const f = (id: string, model: string | null, top = false) => ({ id, model, top });
const finals = [f("a1", "01"), f("b1", "02"), f("a2", "01"), f("a3", "01", true), f("b2", "02"), f("a4", "01"), f("a5", "01")];

describe("withCovers", () => {
  it("puts a model's picks first in its own slots, the first as top, other models untouched", () => {
    const out = withCovers(finals, { "01": ["a5", "a2", "zz", "b1"] });
    expect(out.map((x) => x.id)).toEqual(["a5", "b1", "a2", "a1", "b2", "a3", "a4"]);
    expect(out.filter((x) => x.top).map((x) => x.id)).toEqual(["a5"]);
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
