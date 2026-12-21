import { describe, expect, it } from "vitest";
import { PROJECTS } from "@/lib/work/work";
import { ROOMS, inLens, roomOf, type LensKey } from "@/lib/work/lenses";
import { lensCounts, roomByLabel, roomLabel, wallList } from "@/lib/work/wall-list";

const work = PROJECTS.map((p) => ({ slug: p.slug, cats: p.categories.map((c) => c.slug) }));
const cats = (p: (typeof work)[number]) => p.cats;
const LENS = Object.keys(ROOMS) as Exclude<LensKey, "all">[];

describe("wall list", () => {
  it("All is every project in live order", () => {
    expect(wallList(work, cats, "all", null)).toBe(work);
    expect(lensCounts(work, cats).all).toBe(work.length);
  });
  it("counts each project once, under its own lens", () => {
    const n = lensCounts(work, cats);
    expect(LENS.reduce((s, k) => s + n[k], 0)).toBe(work.length);
  });
  it("a lens lists its own projects first, then the ones it also shows", () => {
    for (const k of LENS) {
      const own = wallList(work, cats, k, null).map((p) => inLens(p.slug, p.cats, k));
      expect(own).toEqual([...own].sort());
      expect(own.filter((t) => t === 0).length).toBe(lensCounts(work, cats)[k]);
    }
  });
  it("its rooms split the lens list with nothing lost or twice", () => {
    for (const k of LENS) {
      const whole = wallList(work, cats, k, null).map((p) => p.slug);
      const parts = ROOMS[k].flatMap((r) => wallList(work, cats, k, r).map((p) => p.slug));
      expect([...parts].sort()).toEqual([...whole].sort());
    }
  });
  it("a room holds the projects roomOf puts there", () => {
    const r = ROOMS.people[0];
    for (const p of wallList(work, cats, "people", r)) expect(roomOf(p.cats, "people")).toBe(r);
  });
  it("finds a room by its chip label", () => {
    const chip = { portraits: "Portraits" };
    const r = ROOMS.people[0];
    expect(roomLabel(r, chip)).toBe("Portraits");
    expect(roomByLabel("people", "Portraits", chip)).toBe(r);
    expect(roomByLabel("all", "Portraits", chip)).toBeNull();
    expect(roomByLabel("people", "Nope", chip)).toBeNull();
  });
});
