import { describe, expect, it } from "vitest";
import { cleanOrder, clientOrder, orderLock, publicView, shotOrder, type Proof } from "@/lib/proofs/proof-model";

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
