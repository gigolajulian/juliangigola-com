import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/beacon/route";

/* /api/beacon: public, always 204. A good page view lands in Analytics
   Engine; junk, an oversize body or a refused path writes nothing. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const post = (body: string) => POST(new Request("https://juliangigola.com/api/beacon", { method: "POST", body }));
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
  });

  it("writes each funnel step as an event row with the session slug, no more", async () => {
    const writeDataPoint = vi.fn();
    ctx.env = { BEACON: { writeDataPoint } };
    await post(JSON.stringify({ ...ok, v: false, c: [], e: [["book", "portraits"], ["pay", "portraits"], ["name", "Ana"]] }));
    expect(writeDataPoint).toHaveBeenCalledTimes(2);
    expect(writeDataPoint.mock.calls[0][0]).toEqual({
      indexes: ["/portfolio"],
      blobs: ["/portfolio", "event", "book", "phone", "portraits"],
      doubles: [0, 0, 0.4],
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
