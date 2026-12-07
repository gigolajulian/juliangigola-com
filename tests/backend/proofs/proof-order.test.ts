import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import type { Proof } from "@/lib/proofs/proof-model";
import { readProof, writeProof } from "@/lib/proofs/proof-store";

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { PATCH } = await import("@/app/api/proof/gallery/route");
const { DELETE } = await import("@/app/api/proof/route");

const TOKEN = "AbCdEfGh12345678";
let kv: FakeKV;
const read = async () => (await readProof(kv as never, (await sealer(LEADS_KEY))!, TOKEN))!;
const put = async (more: Partial<Proof>) => writeProof(kv as never, (await sealer(LEADS_KEY))!, { ...(await read()), ...more });
beforeEach(async () => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY, PROOFS: { delete: vi.fn(async () => {}) } };
  const p = {
    token: TOKEN,
    name: "Test",
    frames: ["a", "b", "c"].map((id, i) => ({ id, file: `${id}.jpg`, w: 1, h: 1, t: 10 + i })),
    selects: [],
    notes: {},
    card: { id: "b", x: 0, y: 0, w: 50 },
  };
  await writeProof(kv as never, (await sealer(LEADS_KEY))!, p as unknown as Proof);
});
const patch = async (body: Record<string, unknown>) =>
  (await PATCH(
    new Request("https://juliangigola.com/api/proof/gallery", {
      method: "PATCH",
      headers: { "cf-access-jwt-assertion": KEY, "content-type": "application/json" },
      body: JSON.stringify({ token: TOKEN, ...body }),
    }),
  ))!;

describe("the desk's order", () => {
  it("saves an order of real ids and clears it with null", async () => {
    expect((await patch({ order: ["c", "zz", "a"] })).status).toBe(200);
    expect((await read()).order).toEqual(["c", "a"]);
    expect((await patch({ order: null })).status).toBe(200);
    expect((await read()).order).toBeUndefined();
  });
  it("refuses a bad order and leaves the rest alone", async () => {
    expect((await patch({ order: "c,a" })).status).toBe(400);
    expect((await read()).order).toBeUndefined();
  });
  it("is locked once selects are in, until Reopen", async () => {
    await put({ submittedAt: new Date().toISOString(), selects: ["a"] });
    expect((await patch({ order: ["c", "b", "a"] })).status).toBe(409);
    expect((await read()).order).toBeUndefined();
    // Other settings still save.
    expect((await patch({ name: "New" })).status).toBe(200);
  });
  it("removing frames drops them from the order and resets a removed cover", async () => {
    await patch({ order: ["c", "b", "a"] });
    const r = await DELETE(
      new Request(`https://juliangigola.com/api/proof?token=${TOKEN}&ids=b`, { method: "DELETE", headers: { "cf-access-jwt-assertion": KEY } }),
    );
    expect(r!.status).toBe(200);
    const p = await read();
    expect(p.order).toEqual(["c", "a"]);
    expect(p.card).toBeUndefined();
    expect(p.frames.map((f) => f.id)).toEqual(["a", "c"]);
  });
});
