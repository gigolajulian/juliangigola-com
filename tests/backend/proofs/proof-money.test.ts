import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY } from "../fakes";
import { readLog } from "@/lib/leads/activity-log";
import { sealer } from "@/lib/seal";
import type { Proof } from "@/lib/proofs/proof-model";

/* Money and client access on proofs (audit of 2026-12-07): the picks a payment is checked against, a bank transfer
   that clears later, and finals left unsent when a gallery is archived. */

const pub = vi.hoisted(() => ({ p: null as unknown }));
vi.mock("@/lib/proofs/proof-store", async (orig) => ({
  ...(await orig<typeof import("@/lib/proofs/proof-store")>()),
  readPublic: async () => pub.p,
}));
const { withViews, readProof } = await import("@/lib/proofs/proof-store");
const { settleTransfer } = await import("@/lib/proofs/submit");
const { deliveryIn } = await import("@/lib/proofs/delivery-serve");

const proof = (over: Partial<Proof> = {}): Proof => ({
  token: "tok1",
  name: "Shoot",
  email: "bride@example.com",
  included: 15,
  price: 25,
  days: 14,
  createdAt: "",
  frames: [],
  selects: ["a", "b"],
  notes: {},
  views: 0,
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

describe("withViews while a checkout is open", () => {
  it("keeps the picks that were sent to Checkout, not a later autosave from another visitor", () => {
    expect(withViews(proof({ checkout: "cs_test_A" }), { selects: ["x", "y", "z"] }).selects).toEqual(["a", "b"]);
    // Before any checkout the autosave is still the live picks.
    expect(withViews(proof(), { selects: ["x"] }).selects).toEqual(["x"]);
  });
});

describe("settleTransfer", () => {
  it("writes a cleared bank payment and puts it on the client's lead, once", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ payment_status: "paid" }));
    const kv = new FakeKV();
    const s = (await sealer(LEADS_KEY))!;
    const env = { INBOX: kv, LEADS_KEY, STRIPE_SECRET_KEY: "sk_test_x" } as never;
    const p = proof({ submittedBy: "mom@example.com", paid: { session: "cs_test_A", amount: 12500, at: "", pending: true } });
    const done = await settleTransfer(env, kv as never, s, p);
    expect(done.paid?.pending).toBeUndefined();
    expect((await readProof(kv as never, s, "tok1"))?.paid?.pending).toBeUndefined();
    await settleTransfer(env, kv as never, s, p);
    const log = await readLog(kv as never, s, await s.id("mom@example.com"));
    expect(log.map((e) => [e.kind, e.ref, e.amount])).toEqual([["payment", "cs_test_A", 125]]);
  });
  it("keeps the payment settling when the lead write fails, so the next check tries again", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ payment_status: "paid" }));
    const kv = new FakeKV();
    const s = (await sealer(LEADS_KEY))!;
    const p = proof({ paid: { session: "cs_test_A", amount: 12500, at: "", pending: true } });
    // No LEADS_KEY in env: recordLead cannot seal and answers "failed".
    expect(await settleTransfer({ INBOX: kv, STRIPE_SECRET_KEY: "k" } as never, kv as never, s, p)).toBe(p);
    expect(await readProof(kv as never, s, "tok1")).toBeNull();
  });
  it("leaves a payment still on its way alone", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ payment_status: "unpaid", amount_total: 12500, payment_intent: { status: "processing" } }));
    const kv = new FakeKV();
    const s = (await sealer(LEADS_KEY))!;
    const p = proof({ paid: { session: "cs_test_A", amount: 12500, at: "", pending: true } });
    expect(await settleTransfer({ INBOX: kv, LEADS_KEY, STRIPE_SECRET_KEY: "k" } as never, kv as never, s, p)).toBe(p);
    expect(await readLog(kv as never, s, await s.id("bride@example.com"))).toEqual([]);
  });
});

describe("deliveryIn once the gallery closes", () => {
  const ID = "11082026-k7m2q9xd";
  const env = { INBOX: new FakeKV(), PROOFS: {}, LEADS_KEY } as never;
  const finals = [{ id: "f1", file: "A.jpg", w: 1, h: 1, bytes: 1, crc: 1 }];
  const past = new Date(Date.now() - 86_400_000).toISOString();
  it("shuts unsent finals of an archived gallery", async () => {
    pub.p = proof({ finals, archivedAt: past });
    expect(await deliveryIn(env, ID, null)).toMatchObject({ shut: "closed" });
  });
  it("still opens unsent finals past the proofs' close date, for Julian's look before Send finals", async () => {
    pub.p = proof({ finals, closesAt: past });
    expect(await deliveryIn(env, ID, null)).not.toHaveProperty("shut");
  });
});
