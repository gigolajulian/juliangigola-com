import { describe, expect, it } from "vitest";
import { BRANDS, brandBlocks, brandCounts, brandLine, frameAt, frameOrder, withSpec } from "@/lib/work/brand-blocks";
import { getProject, projectsIn } from "@/lib/work/work";
import ORDER from "@/lib/work/portfolio-order.json";

describe("brand blocks (/brand-campaigns)", () => {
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

  it("a block's line gives the year and use it has, and leaves out what is not known", () => {
    expect(brandLine({ year: "2024", use: "Merch release" })).toBe("Photography and direction · 2024 · Merch release");
    expect(brandLine({ year: "2025" })).toBe("Photography and direction · 2025");
    expect(brandLine({ role: "Photography" })).toBe("Photography");
    expect(BRANDS.filter((b) => b.spec && b.use)).toEqual([]);
    for (const b of BRANDS) expect(b.year, b.slug).toMatch(/^20\d\d(–20\d\d)?$/);
  });

  it("spec work is counted apart from campaigns, and says so in its label", () => {
    const { campaigns, spec } = brandCounts(BRANDS);
    expect(campaigns + spec).toBe(BRANDS.length);
    expect(BRANDS.filter((b) => b.spec).map((b) => b.slug)).toEqual(["oakley-x-nike", "diesel"]);
    expect(spec).toBe(2);
    for (const b of BRANDS) expect(withSpec(b.slug, "Brand Campaigns").includes("spec"), b.slug).toBe(!!b.spec);
  });

  it("a photo's alt text calls spec work spec, never a brand campaign", () => {
    for (const b of BRANDS)
      for (const { alt } of getProject(b.slug)!.images) expect([alt.includes("(Spec Campaign)"), alt.includes("(Brand Campaigns)")], alt).toEqual([!!b.spec, !b.spec]);
  });
});
