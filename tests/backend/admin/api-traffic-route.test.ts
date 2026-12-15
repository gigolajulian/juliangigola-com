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

beforeEach(() => {
  queries.length = 0;
  ctx.env = { TEST_ACCESS: "signed-in", CF_ANALYTICS_TOKEN: "cf-analytics-secret-value" };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.body) queries.push(String(init.body));
    if (url.startsWith("https://api.github.com/")) return reply({ permissions: { push: true } }, 200, SCOPED);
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
});
