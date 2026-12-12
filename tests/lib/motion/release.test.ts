import { describe, expect, it } from "vitest";
import { releaseStep } from "@/lib/motion/release";

describe("releaseStep", () => {
  it("stays on a short slow drag", () => expect(releaseStep(-60, 0, 400, true, true)).toBe(0));
  it("pages on a slow drag past half a frame", () => expect(releaseStep(-220, 0, 400, true, true)).toBe(1));
  it("pages on a short flick", () => expect(releaseStep(-40, -0.6, 400, true, true)).toBe(1));
  it("a flick back the way it came cancels", () => expect(releaseStep(-220, 0.6, 400, true, true)).toBe(0));
  it("goes back on a rightward flick", () => expect(releaseStep(30, 0.6, 400, true, true)).toBe(-1));
  it("a soft thumb flick pages", () => expect(releaseStep(-40, -0.3, 414, true, true)).toBe(1));
  it("a throw on from a catch mid-settle pages", () => expect(releaseStep(150, -0.9, 414, true, true)).toBe(1));
  it("a fling pages a wide frame", () => expect(releaseStep(220, 0.9, 1464, true, true)).toBe(-1));
  it("never passes the last frame", () => expect(releaseStep(-300, -1, 400, true, false)).toBe(0));
  it("never passes the first frame", () => expect(releaseStep(300, 1, 400, false, true)).toBe(0));
});
