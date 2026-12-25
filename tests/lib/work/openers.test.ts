import { describe, expect, it } from "vitest";
import { OPENERS, openOn, titleEm } from "@/lib/work/openers";
import { SPREADS } from "@/lib/work/added";
import { spreadFor } from "@/lib/work/spreads";
import { getProject } from "@/lib/work/work";

describe("openers", () => {
  it.each(Object.keys(OPENERS))("%s opens on a horizontal, with every frame kept once and its spreads as picked", (slug) => {
    const frames = getProject(slug)!.images;
    const on = openOn(slug, frames)!;
    expect(on.frames[0].src).toContain(`/${OPENERS[slug].frame}.jpg`);
    expect(on.frames[0].width).toBeGreaterThan(on.frames[0].height);
    expect(on.frames.map((f) => f.src).sort()).toEqual(frames.map((f) => f.src).sort());
    // the frame that gives up the first place lands in a block of its own, never in a pair or a row
    const at = on.frames.indexOf(frames[0]);
    const blocks = spreadFor(slug, frames.length, SPREADS[slug]);
    if (at) expect(blocks?.find((b) => b.frames.includes(at))?.kind).toBe("full");
  });

  it("leaves a project alone when its opener is gone, is upright, or was never picked", () => {
    const frames = getProject("valgur")!.images;
    expect(
      openOn(
        "valgur",
        frames.filter((f) => !f.src.endsWith("/06.jpg")),
      ),
    ).toBeNull();
    expect(
      openOn(
        "valgur",
        frames.map((f) => ({ ...f, width: 1, height: 2 })),
      ),
    ).toBeNull();
    expect(openOn("ravaged", getProject("ravaged")!.images)).toBeNull();
  });

  it("measures a title in em", () => {
    expect(titleEm("Hua")).toBeCloseTo(0.73 + 0.62 + 0.57 - 0.15, 1);
    expect(titleEm("Diesel: For Successful Living")).toBeGreaterThan(titleEm("Industrial Zøne"));
  });
});
