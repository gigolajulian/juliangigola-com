import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { SCOPED, reply } from "../fakes";
import { parseBeacon } from "@/lib/analytics/beacon";

/* /api/seo (behind the GitHub gate, like /api/traffic) and the public
   click-and-scroll beacon that feeds its map. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

afterEach(() => vi.unstubAllGlobals());

describe("GET /api/seo", async () => {
  const { GET } = await import("@/app/api/seo/route");
  const get = (q = "", token?: string) =>
    GET(new Request(`https://juliangigola.com/api/seo${q}`, { headers: token ? { "cf-access-jwt-assertion": token } : {} }));

  it("refuses without a token that can push", async () => {
    expect((await get()).status).toBe(401);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply({ permissions: { push: false } })),
    );
    expect((await get("", "wrong")).status).toBe(401);
  });

  it("answers 503 without CF_ANALYTICS_TOKEN, and refuses a map path that is not a page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply({ permissions: { push: true } }, 200, SCOPED)),
    );
    ctx.env = { TEST_ACCESS: "signed-in" };
    expect((await get("", "signed-in")).status).toBe(503);
    ctx.env = { TEST_ACCESS: "signed-in", CF_ANALYTICS_TOKEN: "k" };
    expect((await get("?map=/x' OR 1=1", "signed-in")).status).toBe(400);
  });
});

describe("the beacon", async () => {
  const { POST } = await import("@/app/api/beacon/route");
  const ok = { p: "/#sessions", v: true, d: 0.5, dev: "desktop", c: [[0.4, 0.6, "Book a session"]] };

  it("takes a well-formed page view and nothing else", () => {
    expect(parseBeacon(ok)).toEqual(ok);
    expect(parseBeacon({ ...ok, p: "/admin" })).toBeNull();
    expect(parseBeacon({ ...ok, p: "/a' --" })).toBeNull();
    expect(parseBeacon({ ...ok, d: 2 })).toBeNull();
    expect(parseBeacon({ ...ok, c: Array(51).fill([0, 0, ""]) })).toBeNull();
    expect(parseBeacon({ ...ok, c: [[5, 0, "off screen"]] })!.c).toEqual([]);
  });

  it("writes one view and one point per press, and the view once per page view", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { TEST_ACCESS: "signed-in", BEACON: { writeDataPoint } };
    const post = (b: unknown) => POST(new Request("https://juliangigola.com/api/beacon", { method: "POST", body: JSON.stringify(b) }));
    expect((await post(ok)).status).toBe(204);
    expect(writeDataPoint.mock.calls.map(([d]) => d.blobs[1])).toEqual(["view", "click"]);
    writeDataPoint.mockClear();
    await post({ ...ok, v: false });
    expect(writeDataPoint.mock.calls.map(([d]) => d.blobs[1])).toEqual(["click"]);
    writeDataPoint.mockClear();
    expect((await post("junk")).status).toBe(204);
    expect(writeDataPoint).not.toHaveBeenCalled();
  });
});

describe("/api/seo: the gate, the token and the map path", async () => {
  const { GET } = await import("@/app/api/seo/route");
  const get = (q = "", token?: string) =>
    GET(new Request(`https://juliangigola.com/api/seo${q}`, { headers: token ? { "cf-access-jwt-assertion": token } : {} }));
  const today = new Date().toISOString().slice(0, 10);

  beforeEach(() => {
    ctx.env = { TEST_ACCESS: "signed-in", CF_ANALYTICS_TOKEN: "cf-analytics-secret-value" };
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.startsWith("https://api.github.com/")) return reply({ permissions: { push: true } }, 200, SCOPED);
      if (url.endsWith("/graphql"))
        return reply({
          data: {
            viewer: {
              accounts: [
                {
                  rumPageloadEventsAdaptiveGroups: [
                    { sum: { visits: 3 }, dimensions: { requestPath: "/portfolio", date: today, refererHost: "" } },
                  ],
                },
              ],
            },
          },
        });
      if (url.includes("/analytics_engine/sql")) return reply({ data: [{ path: "/portfolio", views: 3 }] });
      return reply({}, 404);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("GET /api/seo", () => {
    it("refuses no sign-in and a wrong one", async () => {
      expect((await get()).status).toBe(401);
      expect((await get("", "wrong")).status).toBe(401);
    });

    it("is off without CF_ANALYTICS_TOKEN, and refuses a map path that is not a page", async () => {
      expect((await get("?map=/x' OR 1=1", "signed-in")).status).toBe(400);
      ctx.env = { TEST_ACCESS: "signed-in" };
      expect((await get("", "signed-in")).status).toBe(503);
    });

    it("maps phones or desktops, and reads only the rows without my own visits", async () => {
      const sql: string[] = [];
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        if (url.includes("/analytics_engine/sql")) sql.push(String(init?.body));
        return reply({ data: [] });
      });
      const asked = async (q: string) => {
        sql.length = 0;
        expect((await get(q, "signed-in")).status).toBe(200);
        expect(sql).toHaveLength(3);
        expect(sql.every((s) => s.includes("double4 = 1"))).toBe(true);
        return sql.every((s) => s.includes("blob4 = 'phone'"))
          ? "phone"
          : sql.every((s) => s.includes("blob4 = 'desktop'"))
            ? "desktop"
            : "mixed";
      };
      expect(await asked("?map=/book&dev=phone")).toBe("phone");
      expect(await asked("?map=/book")).toBe("desktop");
      expect(await asked("?map=/book&dev=x' OR 1=1")).toBe("desktop");
    });

    it("answers pages, sources and beacon views, never the token", async () => {
      const res = await get("?days=7", "signed-in");
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain("cf-analytics-secret-value");
      const o = JSON.parse(text);
      expect(o).toMatchObject({ days: 7, visits: 3, google: { error: expect.any(String) }, tracked: [{ path: "/portfolio", views: 3 }] });
      expect(o.pages[0]).toMatchObject({ path: "/portfolio", visits: 3 });
      expect(o.dates).toHaveLength(7);
    });
  });
});
