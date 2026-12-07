import { describe, expect, it } from "vitest";
import { moveIds } from "@/components/proofs/frames";

describe("moveIds", () => {
  const o = ["a", "b", "c", "d", "e"];
  it("moves a selection as one block, in its current order", () => {
    expect(moveIds(o, ["d", "b"], 0)).toEqual(["b", "d", "a", "c", "e"]);
    expect(moveIds(o, ["a"], 99)).toEqual(["b", "c", "d", "e", "a"]);
    // "to #3": the block starts at the third place.
    expect(moveIds(o, ["e"], 2)).toEqual(["a", "b", "e", "c", "d"]);
  });
  it("never drops or doubles a frame", () => {
    const out = moveIds(o, ["c", "c", "zz"], -5);
    expect([...out].sort()).toEqual(o);
  });
});
