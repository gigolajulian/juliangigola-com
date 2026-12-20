import { describe, expect, it } from "vitest";
import { foldWhere } from "@/lib/analytics/where";

/* The Traffic tab's "Where they are" rows folded into countries and their top cities (`lib/analytics/where.ts`). */

const r = (country: string, city: string, n: number | string, region = "") => ({ country, city, region, n });

describe("foldWhere", () => {
  it("is empty with no rows", () => {
    expect(foldWhere([])).toEqual({ total: 0, countries: [], rest: { places: 0, n: 0 } });
  });

  it("ranks countries and their cities, summing the rows of one place", () => {
    const w = foldWhere([r("US", "San Jose", 10, "California"), r("US", "Austin", "4", "Texas"), r("US", "San Jose", 2, "California"), r("IR", "Tehran", 5)]);
    expect(w.total).toBe(21);
    expect(w.countries.map((c) => [c.country, c.n])).toEqual([["US", 16], ["IR", 5]]);
    expect(w.countries[0].cities).toEqual([{ city: "San Jose", n: 12 }, { city: "Austin", n: 4 }]);
    expect(w.countries[0].rest).toBe(0);
  });

  it("caps at 5 countries and 5 cities each and counts what is left out", () => {
    const rows = ["US", "IR", "FR", "GB", "DE", "IT", "ES"].flatMap((c, i) =>
      Array.from({ length: 7 }, (_, j) => r(c, `${c}${j}`, 100 - i * 10 - j)),
    );
    const w = foldWhere(rows);
    expect(w.countries).toHaveLength(5);
    expect(w.countries[0].cities).toHaveLength(5);
    // US: 7 cities of 100 - j; the two smallest (95, 94... j=5,6) are the rest.
    expect(w.countries[0].rest).toBe(95 + 94);
    expect(w.rest.places).toBe(2);
    expect(w.rest.n).toBe(rows.filter((x) => x.country === "IT" || x.country === "ES").reduce((s, x) => s + Number(x.n), 0));
    expect(w.countries.reduce((s, c) => s + c.n, 0) + w.rest.n).toBe(w.total);
  });

  it("keeps a visit with no city in its country's other line, and drops rows with no country or no count", () => {
    const w = foldWhere([r("US", "", 3), r("US", "Austin", 2), r("", "Nowhere", 9), r("FR", "Paris", 0), r("FR", "Paris", "x")]);
    expect(w.total).toBe(5);
    expect(w.countries).toEqual([{ country: "US", n: 5, cities: [{ city: "Austin", n: 2 }], rest: 3 }]);
  });

  it("names the region only when two cities share a name", () => {
    const w = foldWhere([r("US", "Portland", 5, "Oregon"), r("US", "Portland", 3, "Maine"), r("US", "Austin", 1, "Texas")]);
    expect(w.countries[0].cities.map((c) => c.city)).toEqual(["Portland, Oregon", "Portland, Maine", "Austin"]);
  });
});
