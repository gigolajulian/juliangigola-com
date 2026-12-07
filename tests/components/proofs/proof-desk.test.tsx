import { afterEach, describe, expect, it, vi } from "vitest";
import { proofApi, cardCrop, pastCloseDate, cropAt, picksSheet, proofStatus, type ProofRow } from "@/lib/proofs/proof-desk";

afterEach(() => vi.unstubAllGlobals());

const proof = (over: Partial<ProofRow> = {}): ProofRow => ({
  token: "tk1",
  name: "Nov 1 portraits",
  email: "ana@example.com",
  included: 10,
  price: 15,
  days: 14,
  createdAt: "2026-11-01T20:00:00Z",
  frames: [{ id: "f1", file: "DSC1.jpg", w: 100, h: 150 } as never],
  selects: [],
  notes: {},
  views: 0,
  url: "https://juliangigola.com/proof/tk1",
  ...over,
});

const answer = (body: unknown, ok = true) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })),
  );

describe("proof helpers", () => {
  it("closed and status read the gallery state", () => {
    expect(pastCloseDate(proof({ closesAt: "2000-01-01T00:00:00Z" }))).toBe(true);
    expect(pastCloseDate(proof())).toBe(false);
    expect(proofStatus(proof({ sentAt: "2026-11-02T00:00:00Z" }))).toBe("Sent");
    expect(proofStatus(proof({ sentAt: "x", closesAt: "2000-01-01T00:00:00Z" }))).toBe("Sent · closed");
  });

  it("api throws the server error", async () => {
    answer({ error: "nope" }, false);
    await expect(proofApi({ path: "?list" })).rejects.toThrow("nope");
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/proof?list");
  });
});

describe("share-card crop", () => {
  // The card's photo is 1200 x 945.
  it("crops a portrait frame top to bottom at full width", () => {
    const f = { id: "f1", w: 1200, h: 1800 };
    expect(cardCrop(f, 0)).toEqual({ id: "f1", x: 0, y: 0, w: 1200 });
    expect(cardCrop(f, 1)).toEqual({ id: "f1", x: 0, y: 855, w: 1200 });
    expect(cropAt(f, cardCrop(f, 0.25)!)).toBeCloseTo(0.25, 2);
  });
  it("crops a wide frame left to right at full height", () => {
    const f = { id: "f2", w: 3000, h: 945 };
    expect(cardCrop(f, 1)).toEqual({ id: "f2", x: 1800, y: 0, w: 1200 });
    expect(cropAt(f, cardCrop(f, 0.5)!)).toBeCloseTo(0.5, 2);
  });
  it("has no crop without a size", () => expect(cardCrop({ id: "f3", w: 0, h: 0 }, 0.5)).toBeNull());
});

describe("picksSheet", () => {
  const f = (id: string, t: number) => ({ id, file: `DSC${id}.jpg`, w: 2, h: 3, t });
  it("lists picks in shot order, numbered as the client saw them", () => {
    const p = proof({
      frames: [f("c", 3), f("a", 1), f("b", 2), f("d", 4)],
      order: ["d", "a"],
      selects: ["c", "a", "gone"],
    });
    // Client order d a b c: a is 2, c is 4. Shot order puts a first; the vanished select is dropped.
    expect(picksSheet(p)).toEqual({
      rows: [
        { id: "a", n: 2, file: "DSCa.jpg", w: 2, h: 3 },
        { id: "c", n: 4, file: "DSCc.jpg", w: 2, h: 3 },
      ],
      total: 4,
    });
  });
});
