import { describe, expect, it } from "vitest";
import { PEEK } from "@/components/leads/peek";
import { RESPONSE, stepSpring } from "@/lib/motion/spring";

// The peek's run() at 60 Hz: frames until it stops (same stop rule), and the furthest it travels past the target.
function frames(from: number, to: number, zeta: number, response: number) {
  let s = { x: from, v: 0 };
  let n = 0;
  let over = 0;
  while (n < 120) {
    s = stepSpring(s, to, zeta, ((1 / 60) * RESPONSE) / response);
    n++;
    over = Math.max(over, (s.x - to) * Math.sign(to - from));
    if (Math.abs(s.x - to) < 0.002 && Math.abs(s.v) < 0.02) break;
  }
  return { ms: (n * 1000) / 60, over };
}

describe("peek speed", () => {
  it("opens in under 220 ms with almost no settle", () => {
    const o = frames(0, 1, PEEK.openDamping, PEEK.openResponse);
    expect(o.ms).toBeLessThan(220);
    expect(o.over).toBeLessThan(0.005);
  });
  it("closes in under 160 ms", () => {
    expect(frames(1, 0, PEEK.closeDamping, PEEK.closeResponse).ms).toBeLessThan(160);
  });
});
