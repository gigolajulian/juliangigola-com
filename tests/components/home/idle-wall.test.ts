import { describe, expect, it } from "vitest";
import { idleStep, idleWall } from "@/lib/flags/homefix";

describe("homefix idle wall pace", () => {
  it("A waits 1.6 to 2.6s and never pairs; B waits 1.2 to 3.4s and pairs below a quarter", () => {
    expect(idleStep("a", () => 0)).toEqual({ gap: 1600, pair: false });
    expect(idleStep("a", () => 0.999).gap).toBeLessThan(2600);
    expect(idleStep("b", () => 0)).toEqual({ gap: 1200, pair: true });
    expect(idleStep("b", () => 0.999)).toEqual({ gap: 1200 + 0.999 * 2200, pair: false });
  });

  it("keeps ?idlewall for the tab, A by default", () => {
    sessionStorage.clear();
    expect(idleWall()).toBe("a");
    history.replaceState(null, "", "/?idlewall=b");
    expect(idleWall()).toBe("b");
    history.replaceState(null, "", "/");
    expect(idleWall()).toBe("b");
    history.replaceState(null, "", "/?idlewall=a");
    expect(idleWall()).toBe("a");
  });
});
