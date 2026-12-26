import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Wide blurs on every /portfolio cover name made the page freeze, then leap, on a Mac (2026-12-25).
it("the grid's cover names keep to three shadows, none blurred over 24px", () => {
  const css = readFileSync("app/styles/v3.css", "utf8");
  const shadow = css.match(/^\.v3 \.wt-n\{[^}]*text-shadow:([^;}]+)/m)?.[1] ?? "";
  const blurs = [...shadow.matchAll(/(\d+)px rgb/g)].map((m) => Number(m[1]));
  expect(blurs.length).toBeGreaterThan(0);
  expect(blurs.length).toBeLessThanOrEqual(3);
  expect(Math.max(...blurs)).toBeLessThanOrEqual(24);
});
