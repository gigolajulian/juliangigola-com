import { describe, expect, it } from "vitest";
import { BRANDS, brandBlocks, frameAt, frameOrder } from "@/lib/work/brand-blocks";
import { projectsIn } from "@/lib/work/work";
import ORDER from "@/lib/work/portfolio-order.json";

describe("brand blocks (/portfolio/campaigns)", () => {
  it("every configured frame is a frame of its project, and no block is dropped", () => {
    for (const b of BRANDS) for (const src of b.frames) expect(frameAt(src), `${b.slug} ${src}`).toBeDefined();
    expect(brandBlocks()).toHaveLength(BRANDS.length);
  });

  it("covers every campaign project once, in the index order; sector-07 is folded into ukiyosunknown", () => {
    const rank = (s: string) => ORDER.indexOf(s);
    const live = projectsIn("campaigns")
      .map((p) => p.slug)
      .filter((s) => s !== "sector-07")
      .sort((a, b) => rank(a) - rank(b));
    expect(BRANDS.map((b) => b.slug)).toEqual(live);
    expect(BRANDS.find((b) => b.slug === "ukiyosunknown")!.frames).toContain("/work/sector-07/02.jpg");
  });

  it("puts the lead frame left, right, then middle", () => {
    expect([0, 1, 2, 3].map((i) => frameOrder(i).indexOf(0))).toEqual([0, 2, 1, 0]);
  });
});
