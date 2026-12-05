import { describe, expect, it, vi } from "vitest";
import type { Proof } from "../../../lib/proofs/proof-model";
import { mailAdded, resendMail, type ProofBindings } from "../../../lib/proofs/actions";
import { deliveryMail } from "../../../lib/proofs/proof-mail";

/* The desk batch of 2026-12-04: resend, the new-photos mail, Close now. Refusals answer before any IO. */

const store = vi.hoisted(() => ({ proof: undefined as Proof | undefined, written: [] as Proof[] }));
vi.mock("../../../lib/proofs/proof-store", async (actual) => ({
  ...(await actual<typeof import("../../../lib/proofs/proof-store")>()),
  readProof: async () => store.proof,
  writeProof: async (_kv: unknown, _s: unknown, p: Proof) => void store.written.push(p),
  forDesk: (p: Proof) => p,
}));
const { galleryAction } = await import("../../../lib/proofs/desk-api");

const proof = (o: Partial<Proof> = {}): Proof =>
  ({
    token: "aaaaaaaaaaaaaaaa",
    name: "Shoot",
    email: "client@example.com",
    included: 10,
    price: 15,
    days: 14,
    createdAt: "2026-01-01T00:00:00.000Z",
    frames: [],
    selects: [],
    notes: {},
    views: 0,
    ...o,
  }) as Proof;
const desk = new Proxy(
  {},
  {
    get: () => {
      throw new Error("touched the desk");
    },
  },
) as ProofBindings;
const finals = [{ id: "f1" }, { id: "f2" }, { id: "f3" }] as never;

describe("refusals", () => {
  it("resend needs a sent gallery and an address", async () => {
    expect(await resendMail(desk, proof(), undefined, "https://x")).toMatchObject({ status: 409 });
    expect(await resendMail(desk, proof({ email: undefined, sentAt: "2026-12-01T00:00:00Z" }), undefined, "https://x")).toMatchObject({
      status: 400,
    });
  });
  it("the new-photos mail needs a delivery with photos added", async () => {
    expect(await mailAdded(desk, proof({ finals }), undefined)).toMatchObject({ status: 409 });
    expect(await mailAdded(desk, proof({ finals, deliveredAt: "2026-12-01T00:00:00Z" }), undefined)).toMatchObject({ status: 409 });
  });
});

describe("deliveryMail", () => {
  it("says how many were added and how many there are now", () => {
    const m = deliveryMail(proof({ finals, deliveredAt: "2026-12-01T00:00:00Z" }), 2);
    expect(m.subject).toBe("New photos added");
    expect(m.text).toContain("I added 2 photos to your gallery, full size. It now holds 3.");
    expect(deliveryMail(proof({ finals })).subject).toBe("Your photos are ready");
  });
});

describe("close", () => {
  const close = (p: Proof) => {
    store.proof = p;
    store.written = [];
    return galleryAction({} as never, { action: "close", token: "aaaaaaaaaaaaaaaa" }, new Request("https://x/api/proof/action"));
  };
  it("ends the clock now on a sent gallery", async () => {
    const r = await close(proof({ sentAt: "2026-12-01T00:00:00Z", closesAt: "2099-01-01T00:00:00Z" }));
    expect(r.status).toBe(200);
    expect(Date.parse(store.written[0].closesAt!)).toBeLessThanOrEqual(Date.now());
  });
  it("refuses a draft", async () => {
    expect((await close(proof())).status).toBe(409);
    expect(store.written).toHaveLength(0);
  });
});
