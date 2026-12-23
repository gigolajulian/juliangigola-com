import { describe, expect, it } from "vitest";
import { CASE_STUDIES, nextCase } from "@/lib/work/case-studies";
import { CASE_NOTES } from "@/lib/work/case-notes";
import { BEAMS, scene } from "@/lib/work/light-plan";
import { spreadFor } from "@/lib/work/spreads";
import { getProject } from "@/lib/work/work";

describe("case studies", () => {
  it("have photos to sit between, so no section is dropped", () => {
    for (const [slug, sections] of Object.entries(CASE_STUDIES)) {
      const blocks = spreadFor(slug, getProject(slug)!.images.length);
      expect(blocks, slug).toBeTruthy();
      expect(CASE_NOTES[slug]?.brief, slug).toBeTruthy();
      for (const s of sections) expect(s.after, `${slug}: ${s.title}`).toBeLessThanOrEqual(blocks!.length);
    }
  });
  it("lead to each other and back to the first", () => {
    const seen = new Set<string>();
    for (let s = "wired-magazine"; !seen.has(s); s = nextCase(s)!) seen.add(s);
    expect(seen.size).toBe(Object.keys(CASE_STUDIES).length);
    expect(nextCase("diesel")).toBeUndefined();
  });
});

describe("the lighting setup", () => {
  it("draws every part and beam at any tilt", () => {
    for (const v of [0, 0.37, 1]) {
      const s = scene(v);
      expect(s.gradients.filter(Boolean)).toHaveLength(BEAMS.length);
      for (const p of s.paths) expect(p.d).toMatch(/^M[-\d.]/);
      expect(JSON.stringify(s)).not.toMatch(/NaN|Infinity|null/);
    }
  });
});
