import { describe, expect, it } from "vitest";
import { rowBoxes } from "@/lib/proofs/rows";

const P = { w: 1200, h: 1800 };
const L = { w: 1800, h: 1200 };

/** The boxes back in rows: a flex line breaks when the next box no longer fits. */
function lines(boxes: ReturnType<typeof rowBoxes>, width: number, gap = 4) {
  const out: (typeof boxes)[] = [];
  let x = Infinity;
  for (const b of boxes) {
    if (x + gap + b.w + b.rest > width) {
      out.push([]);
      x = -gap;
    }
    out[out.length - 1].push(b);
    x += gap + b.w + b.rest;
  }
  return out;
}

describe("rowBoxes", () => {
  const set = [P, P, L, P, L, L, P, P, P, L, P, P, P, L, P, P, P];

  it.each([292, 382, 760, 1012, 1432, 2552])("fills every row at %i px, whole photos, one height per row", (width) => {
    const boxes = rowBoxes(set, width, width < 513 ? 250 : width < 992 ? 300 : 380, 4, width < 513 ? 1.6 : 1.2);
    expect(boxes).toHaveLength(set.length);
    boxes.forEach((b, i) => expect(b.w / b.h).toBeCloseTo(set[i].w / set[i].h, 1));
    for (const row of lines(boxes, width)) {
      expect(new Set(row.map((b) => b.h)).size).toBe(1);
      const used = row.reduce((t, b) => t + b.w + b.rest, 4 * (row.length - 1));
      expect(used).toBeLessThanOrEqual(width);
      expect(used).toBeGreaterThan(width - 1);
    }
  });

  it("a lone photo stops at the cap and leaves the rest of its row empty", () => {
    const [b] = rowBoxes([P], 1432, 380);
    expect(b.h).toBeCloseTo(456);
    expect(b.w + b.rest).toBeGreaterThan(1431);
  });

  it("takes a frame with no size as a portrait, and an empty look as nothing", () => {
    expect(rowBoxes([{ w: 0, h: 0 }], 1000, 300)[0].w).toBeGreaterThan(0);
    expect(rowBoxes([], 1000, 300)).toEqual([]);
  });
});
