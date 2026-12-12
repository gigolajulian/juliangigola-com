import { describe, expect, it } from "vitest";
import { LAYOUT_KEYS, LAYOUTS, cleanField, slotsOf, textOf, type Text } from "@/lib/proofs/comp-card";
import { compOf } from "@/lib/proofs/comp-card-data";

/* Comp cards: Julian's picks become final ids, every slot is 3:4, and the client's switches reach the printed text. */
const nums = ["46", "50", "52", "55", "56", "64", "74", "87", "107", "126", "133", "140", "141", "207"];
const finals = nums.map((n, i) => ({ id: `f${i}`, file: `PLC00${n.padStart(3, "0")}.jpg` }));
const yves = (fs = finals) => compOf({ token: "t", link: "12072026-8csxa2db", finals: fs } as never)!;
const field = (v: string, up = false) => ({ t: "x", v, up }) as Text;
const on = { email: "a@b.c", ig: "@x", credit: true, date: true };

describe("comp cards", () => {
  it("only for a delivery that has one", () => {
    expect(compOf({ token: "12072026-other000", finals } as never)).toBeNull();
    expect(compOf({ token: "12072026-8csxa2db", finals } as never)).not.toBeNull(); // unrenamed: the link is the token
  });

  it("turns Julian's picks into final ids, one per slot", () => {
    const c = yves();
    expect(c.picks.D).toEqual(["f1", "f10", "f11", "f5", "f3"]); // 50, 133, 140, 64, 55
    for (const k of LAYOUT_KEYS) expect(c.picks[k]).toHaveLength(slotsOf(k).length);
  });

  it("fills a pick that is gone with an unused final", () => {
    const c = yves(finals.filter((f) => f.file !== "PLC00133.jpg"));
    expect(c.picks.D).toHaveLength(5);
    expect(new Set(c.picks.D).size).toBe(5);
  });

  it("keeps every photo slot 3:4", () => {
    for (const k of LAYOUT_KEYS) for (const s of slotsOf(k)) expect(s.h / s.w).toBeCloseTo(4 / 3, 5);
    expect(LAYOUTS.D.size).toEqual([396, 612]);
  });

  it("prints what the client chose", () => {
    const c = yves();
    expect(textOf(field("contact"), c, on)).toBe("a@b.c · @x");
    expect(textOf(field("contact"), c, { ...on, email: " " })).toBe("@x");
    expect(textOf(field("credit", true), c, on)).toBe("PHOTO BY JULIAN GIGOLA");
    expect(textOf(field("credit"), c, { ...on, credit: false })).toBe("");
    expect(textOf(field("date"), c, { ...on, date: false })).toBe("");
    expect(textOf(field("$0"), c, on)).toBe("5′9″");
    expect(textOf(field("line1"), c, on)).toContain("Height 5′9″ (175 cm)");
  });

  it("cleans a typed field to one short line", () => {
    expect(cleanField("  a\nb c  ")).toBe("a b c");
    expect(cleanField("x".repeat(200))).toHaveLength(80);
    expect(cleanField(42)).toBe("");
  });
});
