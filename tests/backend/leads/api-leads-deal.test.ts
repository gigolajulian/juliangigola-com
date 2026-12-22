import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { desk } from "../desk-routes";
import { dealOf } from "@/lib/leads/leads";
import { parseDmItems } from "@/lib/leads/dm-import";
import fixture from "./fixtures/muse-leads-sync.json";

/* paid or collab on a lead: the default, his hand (which wins), Muse's `deal` on an import, and the deal file (`lib/leads/dm-deal.ts`). */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
});
afterEach(() => vi.unstubAllGlobals());

const idOf = async (email: string) => (await sealer(LEADS_KEY)!).id(email);
const importDm = async (items: unknown) => (await desk("POST", "/import/dm", { body: { dry: false, items } })).json();
const open = async (id: string) => (await (await desk("GET", `?id=${id}`)).json()).lead;
const patch = async (id: string, body: object) => desk("PATCH", "", { body: { id, ...body } });
const dealFile = async (items: unknown) => {
  const { POST } = await import("@/app/api/admin/dm-deal/route");
  return (
    await POST(new Request("https://juliangigola.com/api/admin/dm-deal", { method: "POST", body: JSON.stringify({ items }), headers: { "cf-access-jwt-assertion": KEY } }))
  ).json();
};
const MARA = "ig:@mara.vellum";

describe("deal", () => {
  it("is paid for a lead that never had one, and reads Muse's call on an import", () => {
    expect(dealOf({})).toBe("paid");
    expect(parseDmItems([{ ...fixture[0], deal: "collab" }, { ...fixture[1], deal: "barter" }]).items.map((i) => i.deal)).toEqual(["collab", undefined]);
  });

  it("starts paid with no deal key, and collab when the import says so", async () => {
    await importDm([fixture[0], { ...fixture[1], deal: "collab" }]);
    expect((await open(await idOf(MARA))).deal).toBeUndefined();
    expect((await open(await idOf("ig:@oddly.north"))).deal).toBe("collab");
  });

  it("flips by hand, and his choice beats a later import and the deal file", async () => {
    await importDm([fixture[0]]);
    const id = await idOf(MARA);
    expect((await patch(id, { deal: "collab" })).status).toBe(200);
    expect(await open(id)).toMatchObject({ deal: "collab", dealSet: true });
    // A later message with Muse saying paid: the message lands, the deal stays.
    await importDm([{ ...fixture[0], lastAt: "2026-12-18", deal: "paid" }]);
    expect(await open(id)).toMatchObject({ deal: "collab", dealSet: true });
    expect(await dealFile([{ id: "x", ig: "@mara.vellum", deal: "paid" }])).toMatchObject({ set: 0, kept: 1 });
    expect((await open(id)).deal).toBe("collab");
  });

  it("refuses a deal that is neither", async () => {
    await importDm([fixture[0]]);
    expect((await patch(await idOf(MARA), { deal: "barter" })).status).toBe(400);
  });

  it("lets Muse's call change a lead he has not set, on a later file", async () => {
    await importDm([fixture[0]]);
    const id = await idOf(MARA);
    expect(await importDm([{ ...fixture[0], deal: "collab" }])).toMatchObject({ updated: 1 });
    expect(await open(id)).toMatchObject({ deal: "collab" });
    expect((await open(id)).dealSet).toBeUndefined();
    expect(await importDm([{ ...fixture[0], deal: "collab" }])).toMatchObject({ updated: 0, same: 1 });
  });
});

describe("the deal file", () => {
  it("sets deal on existing leads by handle, creates nothing, ignores the rest, and a second run adds nothing", async () => {
    await importDm([fixture[0], fixture[1]]);
    const file = [
      { id: "a", ig: "@Mara.Vellum", deal: "collab" },
      { id: "b", ig: "@oddly.north", deal: "paid" },
      { id: "c", ig: "@nobody.here", deal: "collab" },
      { id: "d", ig: "@mara.vellum", deal: "maybe" },
      { id: "e", deal: "collab" },
    ];
    expect(await dealFile(file)).toEqual({ set: 1, same: 1, kept: 0, unknown: 1, bad: 2 });
    expect((await open(await idOf(MARA))).deal).toBe("collab");
    const all = (await (await desk("GET")).json()).leads;
    expect(all).toHaveLength(2);
    expect(await dealFile(file)).toEqual({ set: 0, same: 2, kept: 0, unknown: 1, bad: 2 });
    expect(all.find((l: { email: string }) => l.email === MARA)).toMatchObject({ deal: "collab" });
  });

  it("finds a website lead by its ig field", async () => {
    const made = await (await desk("POST", "", { body: { name: "Sam", email: "sam@example.com", ig: "sam.example", source: "Website" } })).json();
    expect(await dealFile([{ id: "s", ig: "@sam.example", deal: "collab" }])).toMatchObject({ set: 1 });
    expect((await open(made.id)).deal).toBe("collab");
  });

  it("answers 400 without a list and 401 without a sign-in", async () => {
    const { POST } = await import("@/app/api/admin/dm-deal/route");
    const call = (body: unknown, key?: string) =>
      POST(new Request("https://juliangigola.com/api/admin/dm-deal", { method: "POST", body: JSON.stringify(body), headers: key ? { "cf-access-jwt-assertion": key } : {} }));
    expect((await call({}, KEY)).status).toBe(400);
    expect((await call({ items: [] })).status).toBe(401);
  });
});
