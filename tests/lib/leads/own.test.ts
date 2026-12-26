import { describe, expect, it } from "vitest";
import { cleanOwn, costsCsv, kept, nextRenewal, type Cost } from "@/lib/leads/own";

const id = "a1";
const at = "2026-12-20T10:00:00.000Z";

describe("cleanOwn", () => {
  it("keeps the known fields only, inside their limits", () => {
    expect(cleanOwn("todo", { id, at, text: "  Pick up the coat ", area: "Nope", due: "2026-02-31", evil: 1 })).toEqual({ id, at, text: "Pick up the coat", area: "Mine" });
    expect(cleanOwn("pitch", { id, at, who: "A label", what: "", step: "Waiting", link: "javascript:alert(1)" })).toEqual({ id, at, who: "A label", what: "", step: "Waiting" });
  });
  it("says what is missing", () => {
    expect(cleanOwn("todo", { id, text: " " })).toEqual({ error: "Write what it is first." });
    expect(cleanOwn("cost", { id, what: "Tolls", amount: 0, on: "2026-12-20" })).toEqual({ error: "Add an amount or the miles." });
    expect(cleanOwn("cost", { id, what: "Tolls", amount: 500, on: "soon" })).toEqual({ error: "Pick the day." });
    expect(cleanOwn("bag", { id: "../x", text: "Strobe" })).toEqual({ error: "Not an item." });
  });
  it("takes a drive with miles and no amount", () => expect(cleanOwn("cost", { id, at, what: "Drive", amount: 0, miles: 42, on: "2026-12-20" })).toMatchObject({ amount: 0, miles: 42 }));
});

it("finds the next renewal, short months included", () => {
  expect(nextRenewal({ on: "2026-01-14", every: "year" }, "2026-12-26")).toBe("2027-01-14");
  expect(nextRenewal({ on: "2024-02-29", every: "year" }, "2026-12-26")).toBe("2027-02-28");
  expect(nextRenewal({ on: "2026-01-31", every: "month" }, "2027-02-02")).toBe("2027-02-28");
  expect(nextRenewal({ on: "2026-12-26", every: "month" }, "2026-12-26")).toBe("2026-12-26");
  expect(nextRenewal({ on: "2026-01-14", every: "once" }, "2026-12-26")).toBe("2026-01-14");
});

it("works out what is left, in cents, and never puts aside a loss", () => {
  expect(kept(3900, [{ amount: 71800, miles: 42 }], 25)).toEqual({ income: 390000, spent: 71800, aside: 79550, left: 238650, miles: 42 });
  expect(kept(0, [{ amount: 5000 }], 25)).toMatchObject({ aside: 0, left: -5000 });
});

it("writes a sheet with quotes doubled and no cell that runs as a formula", () => {
  const cost = (o: Partial<Cost>): Cost => ({ id, at, what: "Tolls", amount: 1250, on: "2026-12-20", ...o });
  const csv = costsCsv([cost({ what: '=HYPERLINK("x")' }), cost({ on: "2026-12-01", about: "One, two", lead: "l1", receipt: true })], new Map([["l1", "Maya Ortiz"]]));
  expect(csv.split("\r\n")).toEqual([
    "Date,What,Details,Shoot,Amount,Miles,Receipt",
    '2026-12-01,Tolls,"One, two",Maya Ortiz,12.50,,Yes',
    `2026-12-20,"'=HYPERLINK(""x"")",,,12.50,,No`,
  ]);
});
