import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, reply } from "../fakes";
import { sealer } from "@/lib/seal";
import type { Proof } from "@/lib/proofs/proof-model";
import { readProof, writeProof } from "@/lib/proofs/proof-store";

/* Proofs, audit of 2026-12-07 (5, 13, 14): a card payment whose browser never came back, a send that raced a desk
   edit, and a tracking flush that raced a picks save. Stripe is a stubbed fetch. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { send, selectsPatch, track } = await import("@/lib/proofs/gallery-api");
const { listGalleries } = await import("@/lib/proofs/desk-api");

const GALLERY = "AbCdEfGh12345678";
let kv: FakeKV;
const seal = async () => (await sealer(LEADS_KEY))!;
const stored = async () => (await readProof(kv as never, await seal(), GALLERY))!;
const req = (body: unknown) => new Request("https://juliangigola.com/api/proof/x", { method: "POST", body: JSON.stringify(body) });
const base = (over: Partial<Proof> = {}) =>
  ({
    token: GALLERY,
    name: "Test",
    included: 1,
    price: 15,
    days: 14,
    createdAt: new Date().toISOString(),
    frames: ["a", "b", "c"].map((id) => ({ id, file: `${id}.jpg`, w: 1, h: 1 })),
    selects: [],
    notes: {},
    views: 0,
    ...over,
  }) as Proof;

beforeEach(async () => {
  kv = new FakeKV();
  ctx.env = {
    INBOX: kv,
    LEADS_KEY,
    STRIPE_SECRET_KEY: "sk_test_x",
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
    DOWNLOAD_LIMIT: { limit: async () => ({ success: true }) },
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("listGalleries", () => {
  it("locks the selects of a card payment whose client never came back to the gallery", async () => {
    await writeProof(kv as never, await seal(), base({ selects: ["a", "b"], checkout: "cs_test_x", submittedBy: "c@example.com" }));
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("/checkout/sessions/cs_test_x?expand")
        ? reply({ status: "complete", payment_status: "paid", amount_total: 1500, metadata: { proof: GALLERY } })
        : reply({}),
    );
    await listGalleries({ env: ctx.env, kv, s: await seal() } as never);
    expect(await stored()).toMatchObject({ submittedAt: expect.any(String), paid: { session: "cs_test_x", amount: 1500 } });
  });
});

describe("send with extras", () => {
  it("keeps a desk edit made while Stripe was answering", async () => {
    await writeProof(kv as never, await seal(), base());
    vi.stubGlobal("fetch", async (url: string) => {
      // Julian relinks the gallery while the checkout is being made.
      await writeProof(kv as never, await seal(), { ...(await stored()), link: "NewLink12345678x" });
      return url.endsWith("/coupons") ? reply({ id: "co_1" }) : reply({ id: "cs_test_y", url: "https://checkout.stripe.com/y" });
    });
    const res = await send(GALLERY, req({}), { email: "c@example.com", selects: ["a", "b"] });
    expect(res.status).toBe(200);
    expect(await stored()).toMatchObject({ link: "NewLink12345678x", checkout: "cs_test_y", selects: ["a", "b"], submittedBy: "c@example.com" });
  });
});

describe("track", () => {
  it("takes the picks the client holds now, so a flush never puts older picks back", async () => {
    await writeProof(kv as never, await seal(), base({ sentAt: new Date().toISOString() }));
    await selectsPatch(GALLERY, new Request("https://juliangigola.com/api/proof/x", { method: "PATCH", body: JSON.stringify({ email: "c@example.com", selects: ["c"] }) }));
    await track(GALLERY, req({}), { email: "c@example.com", seconds: 30, selects: ["a", "c"] });
    const p = await stored();
    expect(p.selects).toEqual(["a", "c"]);
    expect(p.viewers?.["c@example.com"]?.picks).toEqual(["a", "c"]);
    // A flush with no picks leaves them alone.
    await track(GALLERY, req({}), { email: "c@example.com", seconds: 30 });
    expect((await stored()).selects).toEqual(["a", "c"]);
  });
});
