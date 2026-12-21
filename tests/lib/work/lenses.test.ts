import { describe, expect, it } from "vitest";
import { PROJECTS } from "@/lib/work/work";
import { LENSES, ROOMS, filing, inLens, roomOf, roomForCat, type LensKey } from "@/lib/work/lenses";
import FILING from "@/lib/work/lenses.json";

const cats = (p: (typeof PROJECTS)[number]) => p.categories.map((c) => c.slug);
const HIDDEN = ["realestate", "fun-xyz", "rouge"];

describe("lenses", () => {
  it("files every live project, and nothing else", () => {
    const live = PROJECTS.map((p) => p.slug);
    expect(live.filter((s) => !(s in FILING))).toEqual([]);
    expect(Object.keys(FILING).filter((s) => !live.includes(s))).toEqual([]);
    expect(Object.keys(FILING).some((s) => HIDDEN.includes(s))).toBe(false);
  });
  it("puts every project of a lens in exactly one of its rooms", () => {
    for (const l of LENSES.filter((x) => x.k !== "all")) {
      const k = l.k as Exclude<LensKey, "all">;
      for (const p of PROJECTS) if (inLens(p.slug, cats(p), k) !== null) expect(ROOMS[k]).toContain(roomOf(cats(p), k));
    }
  });
  it("keeps each category in one room", () => {
    const seen = Object.values(ROOMS).flat().flatMap((r) => r.cats);
    expect(new Set(seen).size).toBe(seen.length);
  });
  it("follows Julian's calls", () => {
    expect(filing("undisputed", []).lens).toBe("brands");
    expect(filing("glare", []).lens).toBe("editorial");
    expect(filing("future-noir", []).lens).toBe("artists");
    expect(roomForCat("chroma")?.lens).toBe("art");
    expect(roomForCat("coverart")?.lens).toBe("brands");
    expect(roomForCat("events")?.lens).toBe("artists");
  });
  it("files a project lenses.json does not know by its category", () => {
    expect(filing("brand-new", ["headshots"]).lens).toBe("people");
  });
});
