import { describe, expect, it, vi } from "vitest";
import { amountOwed, cleanSettings, type Proof } from "../../../lib/proofs/proof-model";
import { paidTotal } from "../../../lib/leads/activity-log";
import { handPayments, type LeadEvent } from "../../../lib/leads/leads";

/* Paid by hand counts toward what the client owes at Send; more client emails are kept clean. 2026-12-04. */

const store = vi.hoisted(() => ({ proof: undefined as Proof | undefined, written: [] as Proof[] }));
vi.mock("../../../lib/proofs/proof-store", async (actual) => ({
  ...(await actual<typeof import("../../../lib/proofs/proof-store")>()),
  readProof: async () => store.proof,
  writeProof: async (_kv: unknown, _s: unknown, p: Proof) => void store.written.push(p),
  forDesk: (p: Proof) => p,
}));
vi.mock("../../../lib/leads/lead-store", async (actual) => ({
  ...(await actual<typeof import("../../../lib/leads/lead-store")>()),
  recordLead: vi.fn(async () => ({ status: "updated" })),
}));
const { galleryAction } = await import("../../../lib/proofs/desk-api");
const { recordLead } = await import("../../../lib/leads/lead-store");

const proof = (o: Partial<Proof> = {}): Proof =>
  ({
    token: "aaaaaaaaaaaaaaaa",
    name: "Shoot",
    included: 2,
    price: 15,
    days: 14,
    createdAt: "2026-01-01T00:00:00.000Z",
    frames: [],
    selects: ["a", "b", "c"],
    notes: {},
    views: 0,
    ...o,
  }) as Proof;
const act = (p: Proof, b: Record<string, unknown>) => {
  store.proof = p;
  store.written = [];
  return galleryAction({} as never, { token: "aaaaaaaaaaaaaaaa", ...b }, new Request("https://x/api/proof/action"));
};

describe("paid by hand", () => {
  it("counts toward the balance, then the extras", () => {
    const hand = [{ amount: 10_000, at: "2026-12-04T00:00:00Z", how: "Zelle", ref: "hand:1" }];
    expect(amountOwed(proof({ balance: 100, handPaid: hand })).cents).toBe(1500);
    expect(amountOwed(proof({ balance: 100, handPaid: [{ ...hand[0], amount: 11_500 }] })).cents).toBe(0);
  });

  it("records one, refuses Stripe and a bad amount, and takes one back", async () => {
    expect((await act(proof(), { action: "handPaid", amount: 50, method: "Zelle" })).status).toBe(200);
    const paid = store.written[0].handPaid!;
    expect(paid).toMatchObject([{ amount: 5000, how: "Zelle" }]);
    expect((await act(proof(), { action: "handPaid", amount: 50, method: "Stripe" })).status).toBe(400);
    expect((await act(proof(), { action: "handPaid", amount: 0, method: "Cash" })).status).toBe(400);
    expect((await act(proof({ handPaid: paid }), { action: "handUndo", ref: paid[0].ref })).status).toBe(200);
    expect(store.written[0].handPaid).toBeUndefined();
  });

  it("an undo takes the lead's paid total back to 0 and drops it from the list", async () => {
    const rec = vi.mocked(recordLead);
    rec.mockClear();
    await act(proof({ email: "a@x.com" }), { action: "handPaid", amount: 50, method: "Zelle" });
    const paid = store.written[0].handPaid!;
    await act(proof({ email: "a@x.com", handPaid: paid }), { action: "handUndo", ref: paid[0].ref });
    const log = rec.mock.calls.map((c) => (c[2] as { event: LeadEvent }).event);
    expect(paidTotal(log)).toBe(0);
    expect(handPayments(log)).toEqual([]);
  });
});

describe("more client emails", () => {
  it("keeps real addresses, once each, five at most, and clears on empty", () => {
    expect(cleanSettings({ cc: ["a@x.com", "nope", "a@x.com", "b@x.com"] }).cc).toEqual(["a@x.com", "b@x.com"]);
    expect(cleanSettings({ cc: ["1@x.co", "2@x.co", "3@x.co", "4@x.co", "5@x.co", "6@x.co"] }).cc).toHaveLength(5);
    expect(cleanSettings({ cc: [] })).toEqual({ cc: undefined });
  });
});
