import { describe, expect, it, vi } from "vitest";
import { paidFor } from "@/lib/proofs/submit";
import {
  cardPrice,
  cleanNotes,
  coverFrame,
  cleanSelects,
  cleanSettings,
  extraFrames,
  isOpen,
  isStrongId,
  isToken,
  lookStarts,
  previewFinal,
  proofDay,
  proofId,
  amountOwed,
  shootDay,
  shotOrder,
  stage,
} from "@/lib/proofs/proof-model";
import { newToken } from "@/lib/token";
import { nextProofId } from "@/lib/proofs/proof-store";

const frames = ["a", "b", "c"].map((id) => ({ id, file: `${id}.jpg`, w: 1, h: 1 }));

describe("proofs", () => {
  it("orders by capture time only when every frame has one, and splits looks on a 10 minute gap", () => {
    const f = [
      { id: "c", t: 1300 },
      { id: "a", t: 100 },
      { id: "b", t: 400 },
      { id: "d", t: 1400 },
    ];
    expect(shotOrder(f).map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(shotOrder([{ id: "x" }, { id: "y", t: 1 }]).map((x) => x.id)).toEqual(["x", "y"]);
    expect(lookStarts(shotOrder(f))).toEqual([0, 2]);
    expect(lookStarts([{ t: 1 }, { t: 2 }])).toEqual([]);
    expect(lookStarts([{ t: 1 }, {}])).toEqual([]);
  });
  it("previews a delivery by its first five-star final in shot order, or none", () => {
    const fin = (id: string, t: number, top?: boolean) => ({ id, file: `${id}.jpg`, w: 1, h: 1, bytes: 1, crc: 1, t, top });
    expect(previewFinal({ finals: [fin("late", 30, true), fin("plain", 10), fin("early", 20, true)] })?.id).toBe("early");
    expect(previewFinal({ finals: [fin("early", 20, true), fin("plain", 10)], card: { id: "plain", x: 0, y: 0, w: 50 } })?.id).toBe("plain");
    expect(previewFinal({ finals: [fin("early", 20, true)], card: { id: "gone", x: 0, y: 0, w: 50 } })?.id).toBe("early");
    expect(previewFinal({ finals: [fin("plain", 10)] })).toBeNull();
    expect(previewFinal({})).toBeNull();
  });
  it("prices only the frames past the included ones", () => {
    expect(extraFrames(12, 10, 15)).toEqual({ n: 2, dollars: 30 });
    expect(extraFrames(4, 10, 15)).toEqual({ n: 0, dollars: 0 });
  });
  it("charges a reopened gallery only for new extras", () => {
    const base = { included: 10, price: 15, selects: Array.from({ length: 13 }, (_, i) => String(i)) };
    expect(amountOwed({ ...base, paid: undefined })).toEqual({ n: 3, balance: 0, cents: 4500 });
    expect(amountOwed({ ...base, paid: { session: "s", amount: 3000, at: "" } })).toEqual({ n: 1, balance: 0, cents: 1500 });
  });
  it("puts the shoot balance before extras, and counts it paid once", () => {
    const base = { included: 10, price: 15, balance: 200, selects: Array.from({ length: 12 }, (_, i) => String(i)) };
    expect(amountOwed({ ...base, paid: undefined })).toEqual({ n: 2, balance: 20000, cents: 23000 });
    expect(amountOwed({ ...base, paid: { session: "s", amount: 23000, at: "" } })).toEqual({ n: 0, balance: 0, cents: 0 });
    expect(amountOwed({ ...base, selects: [...base.selects, "x"], paid: { session: "s", amount: 23000, at: "" } })).toEqual({
      n: 1,
      balance: 0,
      cents: 1500,
    });
  });
  it("reads the pipeline stage", () => {
    expect(stage({})).toBe("Draft");
    expect(stage({ sentAt: "x", firstViewAt: "x" })).toBe("Opened");
    expect(stage({ sentAt: "x", submittedAt: "x" })).toBe("Selects in");
    expect(stage({ sentAt: "x", submittedAt: "x", paid: { session: "s", amount: 1500, at: "x" } })).toBe("Paid");
    expect(stage({ submittedAt: "x", pulledAt: "x" })).toBe("In Lightroom");
  });
  it("never takes a Checkout session that was already counted", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const p = {
      token: "t",
      name: "n",
      included: 10,
      price: 15,
      days: 14,
      createdAt: "",
      frames: [],
      selects: Array.from({ length: 12 }, (_, i) => String(i)),
      notes: {},
      views: 0,
      paid: { session: "cs_test_A", amount: 1500, at: "" },
    };
    expect(await paidFor("sk_test_x", p, "cs_test_A")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
  it("makes 16-character base62 tokens", () => {
    const t = newToken();
    expect(isToken(t)).toBe(true);
    expect(new Set(Array.from({ length: 200 }, newToken)).size).toBe(200);
  });
  it("makes date ids by Pacific day with the next free counter", () => {
    // 2026-11-07 06:30 UTC is still Nov 6 in San Jose.
    expect(proofDay(Date.UTC(2026, 10, 7, 6, 30))).toBe("11062026");
    expect(proofId("11062026", [], "k7q2")).toBe("11062026-01-k7q2");
    expect(proofId("11062026", ["11062026-01-aaaa", "11062026-03-bbbb", "11052026-07-cccc", "Ab3dEf6hJk9mNp2q"], "zz00")).toBe(
      "11062026-04-zz00",
    );
    const t = proofId("11062026", []);
    expect(isToken(t)).toBe(true);
  });
  it("makes shoot ids from the shoot day and 8 unmistakable characters", async () => {
    const taken = new Set(["proof:11082026-aaaaaaaa"]);
    const kv = { get: async (k: string) => (taken.has(k) ? "x" : null) } as unknown as Parameters<typeof nextProofId>[0];
    const id = await nextProofId(kv, "11082026");
    expect(id).toMatch(/^11082026-[2-9a-hjkmnp-tv-z]{8}$/);
    expect(isToken(id) && isStrongId(id)).toBe(true);
    expect(isStrongId("11062026-01-k7q2")).toBe(false);
    expect(isToken("11082026-aaaaaaa0")).toBe(false);
    expect(isToken("11082026-aaaaaaal")).toBe(false);
    expect(shootDay("11082026")).toBe("11082026");
    expect(shootDay("02302026")).toBeNull();
    expect(shootDay("1108202")).toBeNull();
  });
  it("accepts both token formats and nothing looser", () => {
    expect(isToken("Ab3dEf6hJk9mNp2q")).toBe(true);
    expect(isToken("11062026-01-k7q2")).toBe(true);
    for (const bad of [
      "11062026-01",
      "11062026-01-K7Q2",
      "11062026-1-k7q2",
      "11062026-01-k7q",
      "1106202-01-k7q2",
      "11062026-01-k7q2x",
      "Ab3dEf6hJk9mNp2",
      "../11062026-01-k7q2",
      42,
      null,
    ])
      expect(isToken(bad)).toBe(false);
  });
  it("keeps selects to real frames, once each, in pick order", () => {
    expect(cleanSelects(["c", "x", "a", "c", 3], frames)).toEqual(["c", "a"]);
    expect(cleanSelects("a", frames)).toEqual([]);
  });
  it("keeps notes only on selected frames", () => {
    expect(cleanNotes({ a: " warmer ", b: "x", c: "  " }, ["a", "c"])).toEqual({ a: "warmer" });
  });
  it("clamps settings", () => {
    expect(cleanSettings({ price: 15000, included: -2, days: "14", email: "nope" })).toEqual({
      price: 500,
      included: 0,
      days: 14,
      email: undefined,
    });
  });
  it("takes the watermark switch as a boolean, ignores anything else", () => {
    expect(cleanSettings({ email: `${"a".repeat(189)}@example.com` })).toEqual({ email: undefined });
    expect(cleanSettings({ watermark: true })).toEqual({ watermark: true });
    expect(cleanSettings({ watermark: "false" })).toEqual({ watermark: false });
    expect(cleanSettings({ watermark: 1 })).toEqual({});
  });
  it("previews the first frame only when watermarked and open", () => {
    expect(coverFrame({ frames, watermark: true })).toEqual(frames[0]);
    expect(coverFrame({ frames, watermark: false })).toBeNull();
    expect(coverFrame({ frames, watermark: true, closesAt: "2020-01-01T00:00:00Z" })).toBeNull();
    expect(coverFrame({ frames: [], watermark: true })).toBeNull();
  });
  it("takes a preview pick as a frame and a crop, or null to clear it", () => {
    expect(cleanSettings({ card: { id: "86612442", x: 0, y: "170", w: 1334 } })).toEqual({
      card: { id: "86612442", x: 0, y: 170, w: 1334 },
    });
    expect(cleanSettings({ card: null })).toEqual({ card: undefined });
    expect(cleanSettings({ card: { id: "@/x", x: 0, y: 0, w: 100 } })).toEqual({});
    expect(cleanSettings({ card: { id: "a", x: 0, y: 0 } })).toEqual({});
  });
  it("previews the picked frame when it is still in the gallery", () => {
    expect(coverFrame({ frames, watermark: true, card: { id: frames[1].id, x: 0, y: 0, w: 100 } })).toEqual(frames[1]);
    expect(coverFrame({ frames, watermark: true, card: { id: "gone", x: 0, y: 0, w: 100 } })).toEqual(frames[0]);
    expect(coverFrame({ frames, watermark: false, card: { id: frames[1].id, x: 0, y: 0, w: 100 } })).toBeNull();
  });
  it("is open until closesAt", () => {
    expect(isOpen({ closesAt: undefined })).toBe(true);
    expect(isOpen({ closesAt: "2020-01-01T00:00:00Z" })).toBe(false);
  });
});

describe("proof activity log", () => {
  it("logs opens once per device and diffs picks into pick and unpick", async () => {
    const { withViewerEvent, device } = await import("@/lib/proofs/proof-model");
    let v = withViewerEvent(undefined, "t1", { kind: "open", device: "iPhone · Safari", place: "San Jose, CA, US", name: "Maya" });
    expect(v.name).toBe("Maya");
    v = withViewerEvent(v, "t2", { picks: ["a", "b"] });
    v = withViewerEvent(v, "t3", { picks: ["b", "c"] });
    v = withViewerEvent(v, "t4", { kind: "open", device: "iPhone · Safari", looks: { a: 500_000 }, seconds: 9999 });
    expect(v.visits).toBe(2);
    expect(v.devices).toEqual(["iPhone · Safari"]);
    expect(v.picks).toEqual(["b", "c"]);
    expect(v.events.map((e) => `${e.kind}${e.id ?? ""}`)).toEqual(["open", "picka", "pickb", "pickc", "unpicka", "open"]);
    expect(v.looks.a).toBe(120_000);
    expect(v.seconds).toBe(120);
    expect(
      device("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"),
    ).toBe("iPhone · Safari");
  });
});

describe("bank payments", () => {
  const p = {
    token: "t",
    name: "n",
    included: 10,
    price: 15,
    days: 14,
    createdAt: "",
    frames: [],
    selects: Array.from({ length: 12 }, (_, i) => String(i)),
    notes: {},
    views: 0,
  };
  const reply = (body: unknown) => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body)));
  it("locks on an accepted bank payment and marks it settling", async () => {
    const f = reply({ status: "complete", payment_status: "unpaid", amount_total: 3000, metadata: { proof: "t" } });
    expect(await paidFor("sk_test_x", p, "cs_test_B")).toMatchObject({ amount: 3000, pending: true });
    f.mockRestore();
  });
  it("clears or drops a settling payment", async () => {
    const { recheckTransfer } = await import("@/lib/proofs/submit");
    const q = { ...p, paid: { session: "cs_test_B", amount: 3000, at: "", pending: true } };
    let f = reply({ payment_status: "paid", amount_total: 3000 });
    expect((await recheckTransfer("sk_test_x", q))?.paid).toMatchObject({ amount: 3000, pending: undefined });
    f.mockRestore();
    f = reply({ payment_status: "unpaid", amount_total: 3000, payment_intent: { status: "requires_payment_method" } });
    expect((await recheckTransfer("sk_test_x", q))?.paid).toMatchObject({ amount: 0, failed: true });
    f.mockRestore();
  });
});

describe("card price", () => {
  it("is the bank amount plus Stripe's card fee, rounded up, so the card net never falls below it", () => {
    expect(cardPrice(0)).toBe(0);
    expect(cardPrice(15000)).toBe(15500);
    for (let c = 100; c <= 500000; c += 100) {
      const card = cardPrice(c);
      expect(card % 100).toBe(0);
      expect(card * 0.971 - 30).toBeGreaterThanOrEqual(c);
    }
  });
});
