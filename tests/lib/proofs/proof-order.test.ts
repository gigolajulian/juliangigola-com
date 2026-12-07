import { describe, expect, it } from "vitest";
import { cleanOrder, clientOrder, orderLock, placedOutOfTime, placeFrames, publicView, shotOrder, type Proof } from "@/lib/proofs/proof-model";

const fr = (id: string, t?: number) => ({ id, file: `${id}.jpg`, w: 1, h: 1, ...(t ? { t } : {}) });
const ids = (f: { id: string }[]) => f.map((x) => x.id);

describe("clientOrder", () => {
  it("is exactly shot order with no order set", () => {
    const timed = [fr("c", 30), fr("a", 10), fr("b", 20)];
    expect(clientOrder(timed)).toEqual(shotOrder(timed));
    expect(clientOrder(timed, [])).toEqual(shotOrder(timed));
    const untimed = [fr("c"), fr("a", 10)];
    expect(ids(clientOrder(untimed))).toEqual(["c", "a"]);
  });
  it("follows the saved order, skips ids that are gone, and keeps new frames after in shot order", () => {
    const frames = [fr("a", 10), fr("b", 20), fr("c", 30), fr("d", 40), fr("e", 5)];
    expect(ids(clientOrder(frames, ["c", "x", "a", "c"]))).toEqual(["c", "a", "e", "b", "d"]);
  });
  it("never loses or doubles a frame", () => {
    const frames = Array.from({ length: 300 }, (_, i) => fr(`f${i}`, 1000 - i));
    const order = ids(frames).reverse().slice(0, 150).concat("gone");
    const out = ids(clientOrder(frames, order));
    expect(out).toHaveLength(300);
    expect(new Set(out).size).toBe(300);
  });
});

describe("cleanOrder", () => {
  const frames = [fr("a"), fr("b")];
  it("keeps real ids once, null clears, anything else is refused", () => {
    expect(cleanOrder(["b", "a", "b", "zz", 4], frames)).toEqual(["b", "a"]);
    expect(cleanOrder(null, frames)).toBeNull();
    expect(cleanOrder(["zz"], frames)).toBeNull();
    expect(cleanOrder("a,b", frames)).toBeUndefined();
  });
});

describe("orderLock", () => {
  it("locks once selects are in, after delivery and while archived", () => {
    expect(orderLock({})).toBeNull();
    expect(orderLock({ submittedAt: "x" })).toMatch(/Reopen/);
    expect(orderLock({ deliveredAt: "x" })).toBeTruthy();
    expect(orderLock({ archivedAt: "x" })).toBeTruthy();
  });
});

describe("publicView", () => {
  it("sends frames in the client's order and says when Julian set it", () => {
    const p = { frames: [fr("a", 1), fr("b", 2)], order: ["b"], selects: [], included: 1, price: 1 } as unknown as Proof;
    expect(ids(publicView(p).frames)).toEqual(["b", "a"]);
    expect(publicView(p).ordered).toBe(true);
    expect(publicView({ ...p, order: undefined }).ordered).toBe(false);
  });
});

describe("Lightroom Custom Order (pos)", () => {
  const at = (id: string, t?: number, pos?: number) => ({ ...fr(id, t), ...(pos ? { pos } : {}) });
  it("sorts by place, then frames with none by capture time", () => {
    const frames = [at("a", 10, 3), at("b", 20), at("c", 30, 1), at("d", 5), at("e", 40, 2)];
    expect(ids(shotOrder(frames))).toEqual(["c", "e", "a", "d", "b"]);
  });
  it("falls back to capture time, then upload order, with no place at all", () => {
    expect(ids(shotOrder([at("b", 20), at("a", 10)]))).toEqual(["a", "b"]);
    expect(ids(shotOrder([at("b"), at("a", 10)]))).toEqual(["b", "a"]);
  });
  it("Julian's desk order still wins; frames he left out follow in Lightroom order", () => {
    const frames = [at("a", 10, 2), at("b", 20, 1), at("c", 30, 3)];
    expect(ids(clientOrder(frames))).toEqual(["b", "a", "c"]);
    expect(ids(clientOrder(frames, ["c"]))).toEqual(["c", "b", "a"]);
  });
  it("a republish places every listed frame again and clears the rest", () => {
    const frames = [at("a", 10, 1), at("b", 20, 2), at("c", 30)];
    const placed = placeFrames(frames, ["c", "a", "x", "c"])!;
    expect(placed.map((f) => [f.id, f.pos])).toEqual([["a", 2], ["b", undefined], ["c", 1]]);
    expect(ids(shotOrder(placed))).toEqual(["c", "a", "b"]);
    expect(placeFrames(frames, "c,a")).toBeUndefined();
    expect(placeFrames(frames, [1, 2])).toBeUndefined();
  });
  it("the gallery drops look breaks only when the Lightroom order is not capture order", () => {
    expect(placedOutOfTime([at("a", 10, 1), at("b", 20, 2)])).toBe(false);
    expect(placedOutOfTime([at("a", 10, 2), at("b", 20, 1)])).toBe(true);
    expect(placedOutOfTime([at("a", 10), at("b", 20)])).toBe(false);
    const p = { frames: [at("a", 10, 2), at("b", 20, 1)], selects: [], included: 10, price: 15 } as unknown as Proof;
    expect(publicView(p).ordered).toBe(true);
    expect(publicView(p).frames.map((f) => f.id)).toEqual(["b", "a"]);
  });
});
