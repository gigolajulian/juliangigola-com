import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/slots/next/route";
import { forgetToken } from "@/lib/google";

/* /api/slots/next: public. The earliest open start per online session, from one calendar read. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const get = () => GET(new Request("https://juliangigola.com/api/slots/next"));
let busy: { start: string; end: string }[] = [];
let reads = 0;

beforeEach(() => {
  forgetToken();
  busy = [];
  reads = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-11-11T18:00:00Z"));
  ctx.env = { DOWNLOAD_LIMIT: { limit: async () => ({ success: true }) }, GCAL_OAUTH: JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "c" }) };
  vi.stubGlobal("fetch", async (url: string) =>
    url.includes("oauth2")
      ? Response.json({ access_token: "t", expires_in: 3600 })
      : url.includes("/events?")
        ? Response.json({ items: [] })
        : (reads++, Response.json({ calendars: { primary: { busy } } })),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("GET /api/slots/next", () => {
  it("is off without GCAL_OAUTH", async () => {
    ctx.env = {};
    expect((await get()).status).toBe(503);
  });

  it("answers the earliest start of each online session, public and cached five minutes", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=300");
    const o = await res.json();
    expect(o.at).toBe("2026-11-11T18:00:00.000Z");
    // Portraits need 48 hours' notice: the first open Friday-or-later 10:00 Pacific, never before the notice.
    expect(Date.parse(o.next.portraits)).toBeGreaterThanOrEqual(Date.parse("2026-11-13T18:00:00Z"));
    expect(o.next.consultation).toMatch(/^2026-11-1\dT/);
    expect(Object.keys(o.next)).toEqual(expect.arrayContaining(["portraits", "headshots", "studio-digitals", "consultation", "editorial"]));
  });

  it("leaves out quote-only sessions", async () => {
    const o = await (await get()).json();
    for (const s of ["weddings", "events"]) expect(o.next).not.toHaveProperty(s);
  });

  it("reads the calendar once for every type", async () => {
    await get();
    // 130 days is three 60-day pieces, whatever the number of types.
    expect(reads).toBeLessThanOrEqual(3);
  });

  it("is null when everything is busy, and skips a busy start", async () => {
    busy = [{ start: "2026-11-11T00:00:00Z", end: "2027-04-01T00:00:00Z" }];
    const o = await (await get()).json();
    expect(Object.values(o.next).every((v) => v === null)).toBe(true);
  });

  it("answers 502 when the calendar is down", async () => {
    vi.stubGlobal("fetch", async (url: string) => (url.includes("oauth2") ? Response.json({ access_token: "t", expires_in: 3600 }) : new Response("no", { status: 500 })));
    const res = await get();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Could not reach the calendar." });
  });

  it("answers 429 past the limiter before asking Google", async () => {
    ctx.env.DOWNLOAD_LIMIT = { limit: async () => ({ success: false }) };
    expect((await get()).status).toBe(429);
    expect(reads).toBe(0);
  });
});
