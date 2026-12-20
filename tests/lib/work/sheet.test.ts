import { describe, expect, it } from "vitest";
import { sheetRows } from "@/lib/work/sheet";
import type { Frame } from "@/lib/work/work-types";

// Each frame is its own object (with a src) so the order checks mean something.
let n = 0;
const v = () => ({ src: `v${n++}`, width: 4, height: 5 }) as Frame;
const w = () => ({ src: `w${n++}`, width: 3, height: 2 }) as Frame;
/** "vvHv" -> frames. */
const set = (p: string) => [...p].map((c) => (c === "v" ? v() : w()));
const shape = (rows: ReturnType<typeof sheetRows>["rows"]) =>
  rows.map((r) => r.frames.map((f) => (f.width > f.height ? "H" : "v")).join(""));

function check(p: string, fits: boolean) {
  const frames = set(p);
  const out = sheetRows(frames, fits);
  expect(out.rows.flatMap((r) => r.frames)).toEqual(frames); // never reordered
  return out;
}

describe("sheetRows, verticals only", () => {
  const holes: Record<number, { row: number; col: number; span: number } | null> = {
    0: null,
    1: { row: 1, col: 2, span: 2 },
    2: { row: 1, col: 3, span: 1 },
    3: null,
    4: { row: 2, col: 2, span: 2 },
    5: { row: 2, col: 3, span: 1 },
    6: null,
    7: { row: 3, col: 2, span: 2 },
  };
  for (const fits of [true, false]) {
    for (let k = 0; k <= 7; k++) {
      it(`${k} frames, creditsFit ${fits}`, () => {
        const { rows, hole } = check("v".repeat(k), fits);
        expect(shape(rows)).toEqual(
          [..."v".repeat(Math.floor(k / 3))].map(() => "vvv").concat(k % 3 ? ["v".repeat(k % 3)] : []),
        );
        expect(rows.every((r) => r.kind === "grid")).toBe(true);
        expect(hole).toEqual(holes[k]);
      });
    }
  }
});

describe("sheetRows, mixed", () => {
  const ok = (rows: ReturnType<typeof sheetRows>["rows"]) => {
    for (const [i, r] of shape(rows).entries()) {
      if (rows[i].kind === "just") expect(["vv", "vH", "Hv", "vHv"]).toContain(r);
      else expect(r === "H" || r === "vvv").toBe(true);
    }
  };
  for (let k = 0; k <= 7; k++) {
    it(`${k} verticals before a horizontal and after the last one, creditsFit false`, () => {
      const p = `${"v".repeat(k)}H${"v".repeat(k)}`;
      const { rows, hole } = check(p, false);
      ok(rows);
      expect(hole).toBeNull();
    });
    it(`${k} verticals after a horizontal, creditsFit true keeps the short row and hole`, () => {
      const { rows, hole } = check(`H${"v".repeat(k)}`, true);
      const last = rows[rows.length - 1];
      if (k % 3) {
        expect(last.kind).toBe("grid");
        expect(last.frames).toHaveLength(k % 3);
        expect(hole).toEqual({ row: rows.length, col: (k % 3) + 1, span: 3 - (k % 3) });
      } else expect(hole).toBeNull();
    });
  }
  it("vHv is one row when the credits do not fit", () => {
    const { rows, hole } = check("vHv", false);
    expect(shape(rows)).toEqual(["vHv"]);
    expect(rows[0].kind).toBe("just");
    expect(hole).toBeNull();
  });
  it("a middle run of two pairs up", () => {
    expect(shape(check("vvHH", false).rows)).toEqual(["vv", "H", "H"]);
  });
  it("a lone tail vertical joins the horizontal before it", () => {
    expect(shape(check("HHv", false).rows)).toEqual(["H", "Hv"]);
  });
  it("the real patterns", () => {
    expect(shape(check("vvvvvvvHHvH", false).rows)).toEqual(["vvv", "vvv", "vH", "H", "vH"]);
    expect(shape(check("HHHHHHHHHvvvHvv", false).rows)).toEqual([
      ..."H".repeat(9),
      "vvv",
      "H",
      "vv",
    ]);
    const last = check("HHHHHHHHHvvvHvv", false).rows.at(-1)!;
    expect(last.kind).toBe("just");
    expect(shape(check("vvvHvvvvHHHHHHH", false).rows)).toEqual([
      "vvv",
      "H",
      "vvv",
      "vH",
      ..."H".repeat(6),
    ]);
  });
  it("has no frames, no rows", () => {
    expect(sheetRows([], false)).toEqual({ rows: [], hole: null });
  });
});
