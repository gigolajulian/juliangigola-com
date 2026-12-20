/* ── where visitors are ───────────────────────────────────────────
 * The Traffic tab's "Where they are": session-start beacon rows grouped by
 * country, city and region (`lib/analytics/beacon.ts`, blob9 to 11), folded
 * into the top few countries and each one's top few cities. What the caps
 * leave out is counted in `rest`, so the lines still add up.
 * ─────────────────────────────────────────────────────────────── */

export type WhereRow = { country: string; city: string; region: string; n: number | string };
export type WhereCity = { city: string; n: number };
export type WhereCountry = { country: string; n: number; cities: WhereCity[]; rest: number };
export type Where = { total: number; countries: WhereCountry[]; rest: { places: number; n: number } };

const MAX_COUNTRIES = 5;
const MAX_CITIES = 5;

export function foldWhere(rows: WhereRow[]): Where {
  const by = new Map<string, { n: number; cities: Map<string, { city: string; region: string; n: number }> }>();
  let total = 0;
  for (const r of rows) {
    const n = Math.round(Number(r.n)) || 0;
    if (!r.country || n <= 0) continue;
    total += n;
    const c = by.get(r.country) ?? { n: 0, cities: new Map() };
    c.n += n;
    // A city is its name and region, so two Portlands stay two.
    const key = `${r.city}|${r.region}`;
    const city = c.cities.get(key) ?? { city: r.city, region: r.region, n: 0 };
    city.n += n;
    c.cities.set(key, city);
    by.set(r.country, c);
  }
  const ranked = [...by].sort((a, b) => b[1].n - a[1].n);
  const sum = (list: { n: number }[]) => ({ places: list.length, n: list.reduce((s, x) => s + x.n, 0) });
  return {
    total,
    countries: ranked.slice(0, MAX_COUNTRIES).map(([country, c]) => {
      // A nameless city (Cloudflare had a country only) is only ever in the rest.
      const named = [...c.cities.values()].filter((x) => x.city).sort((a, b) => b.n - a.n);
      const shown = named.slice(0, MAX_CITIES);
      const dupes = (name: string) => named.filter((x) => x.city === name).length > 1;
      const left = c.n - shown.reduce((s, x) => s + x.n, 0);
      return {
        country,
        n: c.n,
        cities: shown.map((x) => ({ city: x.region && dupes(x.city) ? `${x.city}, ${x.region}` : x.city, n: x.n })),
        rest: left,
      };
    }),
    rest: sum(ranked.slice(MAX_COUNTRIES).map(([, c]) => c)),
  };
}
