import { describe, expect, it } from "vitest";
import { CEILING, checkLines, noteRows, quoteLines } from "@/lib/leads/quote-lines";
import { subtotal } from "@/lib/leads/invoice";

/* The connector's prices: the server sums from the site's rates, and money lines are checked hard. */

const total = (a: Parameters<typeof quoteLines>[0]) => {
  const l = quoteLines(a);
  return "error" in l ? l.error : subtotal(l);
};

describe("quoteLines", () => {
  it("prices a session from the site, with extra photos at $25 and the two digitals pairs", () => {
    expect(total({ session: "portraits" })).toBe(600);
    expect(total({ session: "portraits", photos: 20 })).toBe(725);
    expect(total({ session: "portraits", photos: 15 })).toBe(600);
    expect(total({ session: "headshots" })).toBe(400);
    expect(total({ session: "graduation" })).toBe(500);
    expect(total({ session: "studio-digitals" })).toBe(300);
    expect(total({ session: "digitals-and-portraits" })).toBe(800);
    expect(total({ session: "digitals-and-model-test" })).toBe(600);
    expect(total({ session: "portraits", extras: ["rush"] })).toBe(700);
    const l = quoteLines({ session: "portraits", photos: 20 });
    expect(l).toEqual([
      { desc: "Portraits", qty: 1, rate: 600, sub: "15 retouched photos" },
      { desc: "Extra retouched photos", sub: "$25.00 each", qty: 5, rate: 25 },
    ]);
  });
  it("refuses what it cannot price or would not fit", () => {
    expect(total({ session: "weddings" })).toBe("Weddings are priced by Julian. Tell me the amounts.");
    expect(total({ lines: [{ desc: "Wedding day", rate: 4200 }] })).toMatch(/priced by Julian/);
    expect(total({ session: "weddings", fromJulian: true, lines: [{ desc: "Wedding day", rate: 4200 }] })).toBe(4200);
    expect(total({ session: "brunch" })).toMatch(/Name the session/);
    expect(total({ session: "portraits", photos: 10 })).toMatch(/comes with 15/);
    expect(total({ session: "studio-digitals", photos: 20 })).toMatch(/no set count/);
    expect(total({ session: "graduation", photos: 30 })).toMatch(/no set count/);
    expect(total({ session: "headshots", extras: ["rush"] })).toMatch(/offers/);
    expect(total({ session: "portraits", photos: 20, extras: ["rush", "time"] })).toMatch(/At most 3/);
    expect(total({ session: "portraits", fromJulian: true, lines: [{ desc: "x", rate: 1 }] })).toMatch(/not both/);
  });
});

describe("checkLines", () => {
  it("takes good lines and refuses empty, zero, negative, fractional, too long and over the ceiling", () => {
    expect(checkLines([{ desc: "Wedding day", sub: "8 hours", rate: 4200 }], 3)).toEqual([{ desc: "Wedding day", qty: 1, rate: 4200, sub: "8 hours" }]);
    const no = (raw: unknown) => ("error" in (checkLines(raw, 3) as object) ? (checkLines(raw, 3) as { error: string }).error : "ok");
    expect(no([])).toMatch(/at least one/);
    expect(no([{ desc: "", rate: 5 }])).toMatch(/description/);
    expect(no([{ desc: "x", rate: 0 }])).toMatch(/over \$0/);
    expect(no([{ desc: "x", rate: -50 }])).toMatch(/over \$0/);
    expect(no([{ desc: "x", rate: 50, qty: -1 }])).toMatch(/Quantity/);
    expect(no([{ desc: "x", rate: 50, qty: 1.5 }])).toMatch(/Quantity/);
    expect(no([{ desc: "x".repeat(49), rate: 50 }])).toMatch(/too long/);
    expect(no([{ desc: "x", rate: CEILING + 1 }])).toMatch(/Make it on the desk/);
    expect(no([{ desc: "a", rate: 1 }, { desc: "b", rate: 1 }, { desc: "c", rate: 1 }, { desc: "d", rate: 1 }])).toMatch(/At most 3/);
  });
});

describe("noteRows", () => {
  it("breaks a note into the page's rows, and refuses one too long rather than cutting it", () => {
    expect(noteRows(undefined)).toEqual(["Thank you.", "", ""]);
    expect(noteRows("Two looks, one in the studio and one outside at golden hour.")).toEqual(["Two looks, one in the studio and one outside", "at golden hour.", ""]);
    expect(noteRows("word ".repeat(40))).toMatchObject({ error: expect.stringMatching(/three short rows/) });
  });
});
