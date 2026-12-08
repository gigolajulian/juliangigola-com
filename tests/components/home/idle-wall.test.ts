import { describe, expect, it } from "vitest";
import { idleStep } from "@/lib/flags/homefix";

describe("homefix idle wall pace", () => {
  it("waits 1.2 to 3.4s and turns a second card on about one flip in four", () => {
    expect(idleStep(() => 0)).toEqual({ gap: 1200, pair: true });
    expect(idleStep(() => 0.999)).toEqual({ gap: 1200 + 0.999 * 2200, pair: false });
    expect(idleStep(() => 0.3).pair).toBe(false);
  });
});
