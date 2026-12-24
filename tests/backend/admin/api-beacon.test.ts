import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/beacon/route";

/* /api/beacon: public, always 204. A good page view lands in Analytics
   Engine; junk, an oversize body or a refused path writes nothing. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown>, cf: undefined as unknown }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const IG_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0.0.20.101";
const post = (body: string, ua = SAFARI, ip?: string) =>
  POST(new Request("https://juliangigola.com/api/beacon", { method: "POST", body, headers: { "user-agent": ua, ...(ip ? { "cf-connecting-ip": ip } : {}) } }));
const ok = { p: "/portfolio", v: true, d: 0.4, dev: "phone", c: [[0.5, 0.5, "See the work"]] };

describe("POST /api/beacon", () => {
  it("writes the view and each click", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    const res = await post(JSON.stringify(ok));
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(writeDataPoint).toHaveBeenCalledTimes(2);
    expect(writeDataPoint.mock.calls[1][0].blobs).toEqual(["/portfolio", "click", "See the work", "phone"]);
    // double4: every row since my own visits were left out (COUNTED), which is all /admin reads
    expect(writeDataPoint.mock.calls.map(([d]) => d.doubles[3])).toEqual([1, 1]);
  });

  it("writes each funnel step as an event row with the session slug, no more", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    await post(JSON.stringify({ ...ok, v: false, c: [], e: [["book", "portraits"], ["pay", "portraits"], ["name", "Ana"]] }));
    expect(writeDataPoint).toHaveBeenCalledTimes(2);
    expect(writeDataPoint.mock.calls[0][0]).toEqual({
      indexes: ["/portfolio"],
      blobs: ["/portfolio", "event", "book", "phone", "portraits"],
      doubles: [0, 0, 0.4, 1],
    });
    expect(writeDataPoint.mock.calls[1][0].blobs[2]).toBe("pay");
  });

  it("adds the first touch to the view and each event, and marks the view that began the session", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    await post(JSON.stringify({ ...ok, c: [], e: [["book", "portraits"]], s: "ig", um: "bio", uc: "dec", ns: 1 }));
    expect(writeDataPoint.mock.calls[0][0].blobs).toEqual(["/portfolio", "view", "", "phone", "new", "ig", "bio", "dec"]);
    expect(writeDataPoint.mock.calls[1][0].blobs).toEqual(["/portfolio", "event", "book", "phone", "portraits", "ig", "bio", "dec"]);
    writeDataPoint.mockClear();
    await post(JSON.stringify({ ...ok, v: false, c: [], e: [["pay", ""]], s: "google" }));
    expect(writeDataPoint.mock.calls[0][0].blobs).toEqual(["/portfolio", "event", "pay", "phone", "", "google", "", ""]);
  });

  const start = { ...ok, c: [], s: "direct", ns: 1 };
  const SAN_JOSE = { country: "US", city: "San Jose", region: "California", postalCode: "95112", latitude: "37.33", longitude: "-121.89" };

  it("puts the country, city and region on a session's first view, and never the address or the rest of the geo", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    ctx.cf = SAN_JOSE;
    await post(JSON.stringify(start), SAFARI, "203.0.113.7");
    const blobs = writeDataPoint.mock.calls[0][0].blobs;
    expect(blobs).toEqual(["/portfolio", "view", "", "phone", "new", "direct", "", "", "US", "San Jose", "California", ""]);
    const row = JSON.stringify(writeDataPoint.mock.calls);
    for (const leak of ["203.0.113.7", "95112", "37.33", "-121.89"]) expect(row).not.toContain(leak);
  });

  it("writes no place on a later view or an event, and none without geo (local dev)", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    ctx.cf = SAN_JOSE;
    await post(JSON.stringify({ ...start, ns: undefined, e: [["book", ""]] }));
    expect(writeDataPoint.mock.calls[0][0].blobs).toEqual(["/portfolio", "view", "", "phone", "", "direct", "", ""]);
    expect(writeDataPoint.mock.calls[1][0].blobs).toEqual(["/portfolio", "event", "book", "phone", "", "direct", "", ""]);
    writeDataPoint.mockClear();
    ctx.cf = undefined;
    expect((await post(JSON.stringify(start))).status).toBe(204);
    expect(writeDataPoint.mock.calls[0][0].blobs).toEqual(["/portfolio", "view", "", "phone", "new", "direct", "", ""]);
  });

  it("keeps bots out of the places", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    ctx.cf = SAN_JOSE;
    for (const ua of ["Mozilla/5.0 (compatible; Googlebot/2.1)", "HeadlessChrome/120", ""]) {
      writeDataPoint.mockClear();
      await post(JSON.stringify(start), ua);
      expect(writeDataPoint.mock.calls[0][0].blobs).toEqual(["/portfolio", "view", "", "phone", "new", "direct", "", ""]);
    }
  });

  it("counts a direct visit in Instagram's app as Instagram, marks it, and still places it", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    ctx.cf = SAN_JOSE;
    await post(JSON.stringify({ ...start, e: [["book", ""]] }), IG_APP);
    expect(writeDataPoint.mock.calls[0][0].blobs).toEqual(["/portfolio", "view", "", "phone", "new", "ig", "", "", "US", "San Jose", "California", "app"]);
    expect(writeDataPoint.mock.calls[1][0].blobs.slice(5, 8)).toEqual(["ig", "", ""]);
  });

  it("lets a utm source and a referrer beat the Instagram user agent, and counts one visit once", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    ctx.cf = undefined;
    for (const s of ["google", "other", "site"]) {
      writeDataPoint.mockClear();
      await post(JSON.stringify({ ...start, s }), IG_APP);
      expect(writeDataPoint).toHaveBeenCalledTimes(1);
      expect(writeDataPoint.mock.calls[0][0].blobs.slice(5)).toEqual([s, "", "", "", "", "", "app"]);
    }
    // The page already said ig: the server leaves it ig, no second row.
    writeDataPoint.mockClear();
    await post(JSON.stringify({ ...start, s: "ig" }), IG_APP);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
    expect(writeDataPoint.mock.calls[0][0].blobs[5]).toBe("ig");
  });

  it("answers 204 and writes nothing for junk, an oversize body or a refused path", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    for (const body of ["not json", "x".repeat(8_001), JSON.stringify({ ...ok, p: "/admin" })]) expect((await post(body)).status).toBe(204);
    expect(writeDataPoint).not.toHaveBeenCalled();
  });

  it("drops the writes past the per-address limit, still answering 204", async () => {
    const writeDataPoint = vi.fn();
    const keys: string[] = [];
    ctx.env = { BEACON: { writeDataPoint }, DOWNLOAD_LIMIT: { limit: async ({ key }: { key: string }) => (keys.push(key), { success: false }) } };
    expect((await post(JSON.stringify(ok))).status).toBe(204);
    expect(writeDataPoint).not.toHaveBeenCalled();
    expect(keys[0]).toMatch(/^beacon:/);
  });

  it("answers 204 without the BEACON binding", async () => {
    ctx.env = {};
    expect((await post(JSON.stringify(ok))).status).toBe(204);
  });
});
