import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/traffic/route";
import { SCOPED, reply } from "../fakes";

/* /api/traffic: behind a GitHub token that can push, off without
   CF_ANALYTICS_TOKEN, and the Traffic tab from Cloudflare's numbers with
   bots counted apart and Google and Bing not connected. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const get = (token?: string) =>
  GET(new Request("https://juliangigola.com/api/traffic", { headers: token ? { "cf-access-jwt-assertion": token } : {} }));

const queries: string[] = [];
let funnelRows: unknown[] | Error = [];
let sourceRows: unknown[] = [];
let sinceRows: unknown[] = [];
let whereRows: unknown[] | Error = [];
let whereSince: unknown[] = [];
let appRows: unknown[] = [];
let rumSources: { n: number; host: string }[] = [];

beforeEach(() => {
  queries.length = 0;
  funnelRows = [];
  sourceRows = [];
  sinceRows = [];
  whereRows = [];
  whereSince = [];
  appRows = [];
  rumSources = [];
  ctx.env = { TEST_ACCESS: "signed-in", CF_ANALYTICS_TOKEN: "cf-analytics-secret-value" };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.body) queries.push(String(init.body));
    if (url.startsWith("https://api.github.com/")) return reply({ permissions: { push: true } }, 200, SCOPED);
    if (url.includes("/analytics_engine/sql")) {
      if (funnelRows instanceof Error) return reply({ error: funnelRows.message }, 422);
      const sql = String(init?.body);
      if (sql.includes("blob12")) return reply({ data: appRows });
      if (sql.includes("blob9") && sql.includes("MIN(timestamp)")) return reply({ data: whereSince });
      if (sql.includes("blob9")) return whereRows instanceof Error ? reply({ error: whereRows.message }, 422) : reply({ data: whereRows });
      if (String(init?.body).includes("MIN(timestamp)")) return reply({ data: sinceRows });
      if (String(init?.body).includes("blob6")) return reply({ data: sourceRows });
      return reply({ data: funnelRows });
    }
    if (url.endsWith("/graphql") && String(init?.body).includes("refererHost"))
      return reply({ data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: rumSources.map((r) => ({ sum: { visits: r.n }, dimensions: { refererHost: r.host } })) }] } } });
    if (url.endsWith("/graphql"))
      return reply({
        data: {
          viewer: {
            accounts: [{ rumPageloadEventsAdaptiveGroups: [{ sum: { visits: 4 }, dimensions: { x: "2026-11-09" } }] }],
            zones: [
              {
                httpRequestsAdaptiveGroups: [
                  { count: 9, dimensions: { userAgent: "Googlebot/2.1" } },
                  { count: 5, dimensions: { userAgent: "Mozilla/5.0 Safari" } },
                ],
              },
            ],
          },
        },
      });
    return reply({}, 404);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("GET /api/traffic", () => {
  it("refuses no sign-in and a wrong one", async () => {
    expect((await get()).status).toBe(401);
    expect((await get("wrong")).status).toBe(401);
  });

  it("is off without CF_ANALYTICS_TOKEN", async () => {
    ctx.env = { TEST_ACCESS: "signed-in" };
    expect((await get("signed-in")).status).toBe(503);
  });

  it("leaves /admin and /api out of the visit counts", async () => {
    await get("signed-in");
    const rum = queries.filter((q) => q.includes("rumPageloadEventsAdaptiveGroups"));
    expect(rum.length).toBeGreaterThan(0);
    for (const q of rum) expect(q).toContain('AND:[{requestPath_notlike:\\"/admin%\\"},{requestPath_notlike:\\"/api%\\"}]');
  });

  it("answers visits and bots, never the token", async () => {
    const res = await get("signed-in");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("cf-analytics-secret-value");
    const o = JSON.parse(text);
    expect(o).toMatchObject({ visits: 4, bots: 9, google: { error: expect.any(String) }, bing: { error: expect.any(String) } });
    expect(o.topBots[0]).toEqual({ n: 9, key: "Googlebot/2.1" });
  });

  it("answers the booking funnel from the beacon's events, zero for steps not seen", async () => {
    funnelRows = [
      { step: "book", n: 40 },
      { step: "time", n: "20" },
      { step: "pay", n: 8 },
      { step: "paid", n: 4 },
      { step: "contact", n: 6 },
      { step: "other", n: 99 },
    ];
    const o = await (await get("signed-in")).json();
    expect(o.funnel).toEqual({ book: 40, time: 20, pay: 8, paid: 4, contact: 6, sent: 0, plan: 0, plansent: 0 });
    const sql = queries.find((q) => q.includes("jg_beacon"))!;
    expect(sql).toContain("blob2 = 'event'");
    expect(sql).toContain("INTERVAL '7' DAY");
  });

  it("shows zeros for an empty range and for a dataset with no data yet", async () => {
    const zeros = { book: 0, time: 0, pay: 0, paid: 0, contact: 0, sent: 0, plan: 0, plansent: 0 };
    expect((await (await get("signed-in")).json()).funnel).toEqual(zeros);
    funnelRows = new Error("unknown table jg_beacon");
    const res = await get("signed-in");
    expect(res.status).toBe(200);
    expect((await res.json()).funnel).toEqual(zeros);
  });

  it("keeps the traffic numbers when the funnel query fails", async () => {
    funnelRows = new Error("quota exceeded");
    const o = await (await get("signed-in")).json();
    expect(o.visits).toBe(4);
    expect(o.funnel.error).toMatch(/quota exceeded/);
  });

  it("answers the funnel by source for 7 and 28 days, and when the first source was written", async () => {
    sourceRows = [
      { src: "ig", kind: "view", step: "", d7: 30, d28: "90" },
      { src: "ig", kind: "event", step: "book", d7: 10, d28: 25 },
      { src: "ig", kind: "event", step: "pay", d7: 2, d28: 6 },
      { src: "ig", kind: "event", step: "paid", d7: 1, d28: 3 },
      { src: "google", kind: "event", step: "time", d7: 0, d28: 4 },
      { src: "direct", kind: "view", step: "", d7: 11, d28: 40 },
      { src: "ig", kind: "event", step: "sent", d7: 5, d28: 5 },
    ];
    sinceRows = [{ since: "2026-12-15 20:01:02" }];
    const o = await (await get("signed-in")).json();
    expect(o.bySource.since).toBe("2026-12-15 20:01:02");
    expect(o.bySource.d7.ig).toEqual({ visits: 30, book: 10, time: 0, pay: 2, paid: 1 });
    expect(o.bySource.d28.ig).toEqual({ visits: 90, book: 25, time: 0, pay: 6, paid: 3 });
    expect(o.bySource.d7.google).toEqual({ visits: 0, book: 0, time: 0, pay: 0, paid: 0 });
    expect(o.bySource.d28.google.time).toBe(4);
    expect(o.bySource.d28.direct.visits).toBe(40);
    expect(o.bySource.d28.site).toEqual({ visits: 0, book: 0, time: 0, pay: 0, paid: 0 });
    const sql = queries.find((q) => q.includes("blob6 AS src"))!;
    expect(sql).toContain("INTERVAL '7' DAY");
    expect(sql).toContain("INTERVAL '28' DAY");
    expect(sql).toContain("blob5 = 'new'");
  });

  it("shows zeros and no date before any source has been written", async () => {
    const o = await (await get("signed-in")).json();
    expect(o.bySource.since).toBeNull();
    expect(o.bySource.d28.ig.visits).toBe(0);
  });

  it("answers where visitors were: countries with their top cities for 7 days, and when the first place was written", async () => {
    whereRows = [
      { country: "US", city: "San Jose", region: "California", n: 30 },
      { country: "US", city: "Austin", region: "Texas", n: "6" },
      { country: "IR", city: "Tehran", region: "Tehran", n: 4 },
    ];
    whereSince = [{ since: "2026-12-19 18:00:00" }];
    const o = await (await get("signed-in")).json();
    expect(o.where.since).toBe("2026-12-19 18:00:00");
    expect(o.where.total).toBe(40);
    expect(o.where.countries[0]).toEqual({ country: "US", n: 36, cities: [{ city: "San Jose", n: 30 }, { city: "Austin", n: 6 }], rest: 0 });
    expect(o.where.countries[1].country).toBe("IR");
    const sql = queries.find((q) => q.includes("blob9 AS country"))!;
    expect(sql).toContain("INTERVAL '7' DAY");
    expect(sql).toContain("blob5 = 'new'");
    expect(sql).not.toMatch(/ip|address/i);
  });

  it("answers an empty list and no date before any place has been written, and its own error when its query fails", async () => {
    let o = await (await get("signed-in")).json();
    expect(o.where).toEqual({ since: null, total: 0, countries: [], rest: { places: 0, n: 0 } });
    whereRows = new Error("quota exceeded");
    o = await (await get("signed-in")).json();
    expect(o.where.error).toMatch(/quota exceeded/);
    expect(o.visits).toBe(4);
  });

  it("answers the Instagram link taps from KV only: 28 days, null for days not asked, 7 and 28 day totals, never calling Meta", async () => {
    const urls: string[] = [];
    const fetched = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => (urls.push(String(url)), fetched(url, init)));
    const day = new Date().toISOString().slice(0, 10);
    const rows = [
      { name: `ig:taps:${day}`, metadata: { n: 5 } },
      { name: `ig:taps:${new Date(Date.now() - 864e5).toISOString().slice(0, 10)}`, metadata: { n: 0 } },
    ];
    ctx.env.INBOX = {
      list: async () => ({ keys: rows }),
      get: async () => ({ ok: true, at: "2026-12-20T11:00:00.000Z" }),
    };
    const o = await (await get("signed-in")).json();
    expect(o.igTaps).toMatchObject({ status: "ok", total7: 5, total28: 5, updatedAt: "2026-12-20T11:00:00.000Z" });
    expect(o.igTaps.days).toHaveLength(28);
    expect(o.igTaps.days.at(-1)).toEqual({ date: day, taps: 5 });
    expect(o.igTaps.days.at(-2).taps).toBe(0);
    expect(o.igTaps.days[0].taps).toBeNull();
    expect(urls.some((u) => u.includes("instagram.com"))).toBe(false);
  });

  it("says error for the taps when KV is absent or fails, and still answers the rest", async () => {
    let o = await (await get("signed-in")).json();
    expect(o.igTaps.status).toBe("error");
    expect(o.visits).toBe(4);
    ctx.env.INBOX = {
      list: async () => {
        throw new Error("kv down");
      },
      get: async () => null,
    };
    o = await (await get("signed-in")).json();
    expect(o.igTaps).toMatchObject({ status: "error", total7: 0 });
    expect(o.visits).toBe(4);
  });

  it("splits the empty referrer into the Instagram app the beacon saw and the rest", async () => {
    rumSources = [{ n: 2247, host: "" }, { n: 12, host: "www.google.com" }, { n: 5, host: "juliangigola.com" }];
    appRows = [{ n: 300 }];
    let o = await (await get("signed-in")).json();
    expect(o.sources).toEqual([{ n: 1947, key: "direct" }, { n: 300, key: "Instagram app" }, { n: 12, key: "www.google.com" }].sort((a, b) => b.n - a.n));
    // More Instagram sessions than empty referrers (some had one): it never takes out more than were there.
    appRows = [{ n: 9000 }];
    o = await (await get("signed-in")).json();
    expect(o.sources).toEqual([{ n: 2247, key: "Instagram app" }, { n: 12, key: "www.google.com" }]);
    // No beacon data: Cloudflare's row as it was.
    appRows = [];
    o = await (await get("signed-in")).json();
    expect(o.sources[0]).toEqual({ n: 2247, key: "direct / Instagram app" });
  });
});
