import { describe, expect, it } from "vitest";
import { FakeKV, LEADS_KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import type { Proof } from "@/lib/proofs/proof-model";
import { writeProof } from "@/lib/proofs/proof-store";
import { galleryAction } from "@/lib/proofs/desk-api";
import { deliveryIn } from "@/lib/proofs/delivery-serve";

/* Julian, 2026-12-07: "Yes, shut them". A manual Close on the desk shuts unsent finals at /delivery/<id>; the proofs
   clock running out alone does not (his own look before Send finals), and Extend opens them again. */

const GALLERY = "AbCdEfGh12345678";

describe("Close on the desk and unsent finals", () => {
  it("shuts /delivery/<id> on Close and serves it again after Extend", async () => {
    const kv = new FakeKV();
    const s = (await sealer(LEADS_KEY))!;
    const env = { INBOX: kv, PROOFS: {}, LEADS_KEY } as never;
    const p = {
      token: GALLERY,
      name: "Test",
      included: 1,
      price: 15,
      days: 14,
      createdAt: "",
      frames: [],
      selects: [],
      notes: {},
      views: 0,
      sentAt: new Date().toISOString(),
      closesAt: new Date(Date.now() + 86_400_000).toISOString(),
      finals: [{ id: "f1", file: "A.jpg", w: 1, h: 1, bytes: 1, crc: 1 }],
    } as Proof;
    await writeProof(kv as never, s, p);
    const g = { env, kv, s } as never;
    const act = (action: string, more = {}) => galleryAction(g, { token: GALLERY, action, ...more }, new Request("https://x"));

    expect(await deliveryIn(env, GALLERY, null)).not.toHaveProperty("shut");
    expect((await act("close")).status).toBe(200);
    expect(await deliveryIn(env, GALLERY, null)).toMatchObject({ shut: "closed" });
    expect((await act("extend", { days: 7 })).status).toBe(200);
    expect(await deliveryIn(env, GALLERY, null)).not.toHaveProperty("shut");
  });
});
