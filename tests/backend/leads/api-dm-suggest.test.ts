import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { desk } from "../desk-routes";
import fixture from "./fixtures/muse-leads-sync.json";

/* Muse's Instagram files held as suggestions (`lib/leads/dm-suggest.ts`): /api/admin/dm-suggest holds, /api/leads/import/suggest lists and settles. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
});
afterEach(() => vi.unstubAllGlobals());

const idOf = async (email: string) => (await sealer(LEADS_KEY)!).id(email);
const ingest = async (items: unknown, key: string | null = KEY) => {
  const { POST } = await import("@/app/api/admin/dm-suggest/route");
  return POST(
    new Request("https://juliangigola.com/api/admin/dm-suggest", {
      method: "POST",
      body: JSON.stringify({ items }),
      headers: key ? { "cf-access-jwt-assertion": key } : {},
    }),
  );
};
const held = async (items: unknown = fixture) => (await ingest(items)).json();
const pending = async () => ((await (await desk("GET", "/import/suggest")).json()).suggestions as { id: string; item: { email: string } }[]);
const settle = async (body: object) => (await desk("POST", "/import/suggest", { body })).json();
const leads = async () => (await (await desk("GET")).json()).leads as { email: string }[];

describe("POST /api/admin/dm-suggest", () => {
  it("holds each person as a suggestion and makes no lead", async () => {
    expect(await held()).toEqual({ held: 4, imported: 0, dismissed: 0, gone: 0, bad: 1 });
    expect((await pending()).map((s) => s.item.email).sort()).toEqual(["ig:@mara.vellum", "ig:@oddly.north", "ig:@threadbare.tess", "same@example.com"]);
    expect(await leads()).toHaveLength(0);
  });

  it("holds nothing twice when the same file comes again", async () => {
    await held();
    expect(await held()).toMatchObject({ held: 4 });
    expect(await pending()).toHaveLength(4);
  });

  it("is refused without a sign-in and without a list", async () => {
    expect((await ingest(fixture, null)).status).toBe(401);
    expect((await ingest("nope")).status).toBe(400);
  });

  it("skips people who are already leads, on a later file too", async () => {
    await held();
    const mara = (await pending()).find((s) => s.item.email === "ig:@mara.vellum")!;
    expect(await settle({ pick: [mara.id] })).toMatchObject({ added: 1 });
    expect(await held()).toMatchObject({ held: 3, imported: 1 });
    const later = [{ ...fixture[1], thread: "t-2000", firstAt: "2026-12-20", lastAt: "2026-12-20" }, fixture[0]];
    expect(await held(later)).toMatchObject({ held: 1, imported: 1 });
  });

  it("skips dismissed people, on a later file too", async () => {
    await held();
    const north = (await pending()).find((s) => s.item.email === "ig:@oddly.north")!;
    expect(await settle({ drop: [north.id] })).toMatchObject({ dismissed: 1 });
    expect((await pending()).map((s) => s.item.email)).not.toContain("ig:@oddly.north");
    expect(await held()).toMatchObject({ held: 3, dismissed: 1 });
    expect(await held([{ ...fixture[1], lastAt: "2026-12-30" }])).toMatchObject({ held: 0, dismissed: 1 });
  });

  it("skips someone deleted for good", async () => {
    await held();
    const north = (await pending()).find((s) => s.item.email === "ig:@oddly.north")!;
    await settle({ pick: [north.id] });
    await desk("PATCH", "", { body: { id: north.id, trash: true } });
    await desk("DELETE");
    expect(await held()).toMatchObject({ held: 3, gone: 1 });
  });
});

describe("/api/leads/import/suggest", () => {
  it("imports the ticked ones through the same fold as the file import, and leaves the rest waiting", async () => {
    await held();
    const [a, b] = await pending();
    expect(await settle({ pick: [a.id, b.id] })).toEqual({ added: 2, updated: 0, same: 0, dismissed: 0, failed: 0 });
    expect((await leads()).map((l) => l.email).sort()).toEqual([a.item.email, b.item.email].sort());
    expect(await pending()).toHaveLength(2);
    // The lead is the one the file import would make.
    expect((await (await desk("GET", `?id=${a.id}`)).json()).lead).toMatchObject({ source: "Instagram", dm: expect.any(String) });
  });

  it("counts an id it does not hold, and ignores anything that is not an id", async () => {
    expect(await settle({ pick: ["0".repeat(32), "../x", 7], drop: ["nope"] })).toMatchObject({ added: 0, failed: 1, dismissed: 0 });
    expect(await leads()).toHaveLength(0);
  });

  it("is behind the sign-in", async () => {
    expect((await desk("GET", "/import/suggest", { key: null })).status).toBe(401);
    expect((await desk("POST", "/import/suggest", { body: {}, key: null })).status).toBe(401);
  });
});
