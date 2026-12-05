import { afterEach, describe, expect, it, vi } from "vitest";
import type { Proof } from "../../../lib/proofs/proof-model";

/* "Mark as sent": a link Julian shared by hand. No mail, same link, the clock starts.
   Paradox O2, 2026-12-04: 213 finals, opened and downloaded, still a Draft on the desk. */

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
const mark = (p: Proof) => {
  store.proof = p;
  store.written = [];
  return galleryAction({} as never, { action: "marked", token: "aaaaaaaaaaaaaaaa" }, new Request("https://x/api/proof/action"));
};

afterEach(() => vi.useRealTimers());

describe("marked", () => {
  it("delivers a gallery with finals: 60 days, same link, no mail", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-04T20:00:00Z") });
    const r = await mark(proof({ finals: [{ id: "f1" }] as never }));
    expect(r.status).toBe(200);
    const w = store.written[0];
    expect(w.deliveredAt).toBe("2026-12-04T20:00:00.000Z");
    expect(w.sentAt).toBeUndefined();
    expect(w.link).toBeUndefined();
    expect(Date.parse(w.closesAt!) - Date.now()).toBeGreaterThanOrEqual(59 * 864e5);
  });

  it("sends a proof gallery on its own days", async () => {
    const r = await mark(proof({ frames: [{ id: "a" }] as never, days: 14 }));
    expect(r.status).toBe(200);
    expect(store.written[0].sentAt).toBeTruthy();
    expect(store.written[0].deliveredAt).toBeUndefined();
  });

  it("delivers finals shared by hand on a proof gallery already emailed", async () => {
    await mark(proof({ sentAt: "2026-11-20T00:00:00.000Z", finals: [{ id: "f1" }] as never }));
    expect(store.written[0].deliveredAt).toBeTruthy();
  });

  it("leaves a delivered gallery alone and refuses an empty one", async () => {
    await mark(proof({ finals: [{ id: "f1" }] as never, deliveredAt: "2026-11-01T00:00:00.000Z" }));
    expect(store.written).toHaveLength(0);
    expect((await mark(proof())).status).toBe(400);
    expect(store.written).toHaveLength(0);
  });
});
