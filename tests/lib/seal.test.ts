import { describe, expect, it, vi } from "vitest";
import { sealer, sealerFor } from "@/lib/seal";

describe("sealer", () => {
  it("seals and opens a photo-sized payload without overflowing the stack", async () => {
    const s = (await sealer(btoa("k".repeat(32))))!;
    const big = "x".repeat(600_000);
    expect(await s.open<string>(await s.seal(big))).toBe(big);
  });
});

describe("rotating LEADS_KEY", () => {
  const OLD = btoa("o".repeat(32));
  const NEW = btoa("n".repeat(32));

  it("opens what the old key sealed while LEADS_KEY_OLD is set, and seals new values under the new key only", async () => {
    const before = (await sealer(OLD))!;
    const box = await before.seal({ name: "A" });
    const during = (await sealer(NEW, { previous: OLD, idKey: OLD }))!;
    expect(await during.open(box)).toEqual({ name: "A" });
    const fresh = await during.seal({ name: "B" });
    await expect(before.open(fresh)).rejects.toThrow();
    const after = (await sealer(NEW, { idKey: OLD }))!;
    expect(await after.open(fresh)).toEqual({ name: "B" });
    await expect(after.open(box)).rejects.toThrow();
  });

  it("reseal answers a new box for an old one, null for a current one, and throws for one no key opens", async () => {
    const box = await (await sealer(OLD))!.seal(42);
    const during = (await sealer(NEW, { previous: OLD }))!;
    const again = (await during.reseal(box))!;
    expect(await (await sealer(NEW))!.open(again)).toBe(42);
    expect(await during.reseal(again)).toBeNull();
    const stranger = await (await sealer(btoa("s".repeat(32))))!.seal(1);
    await expect(during.reseal(stranger)).rejects.toThrow();
  });

  it("keeps lead ids put through a rotation when LEADS_ID_KEY holds the first key", async () => {
    const id = await (await sealer(OLD))!.id("Someone@Example.com");
    expect(await (await sealerFor({ LEADS_KEY: NEW, LEADS_KEY_OLD: OLD, LEADS_ID_KEY: OLD }))!.id("someone@example.com")).toBe(id);
    expect(await (await sealerFor({ LEADS_KEY: NEW, LEADS_ID_KEY: OLD }))!.id("someone@example.com")).toBe(id);
    expect(await (await sealerFor({ LEADS_KEY: NEW }))!.id("someone@example.com")).not.toBe(id);
  });

  it("refuses a malformed id key, and leaves a malformed old key out rather than refusing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sealerFor({ LEADS_KEY: NEW, LEADS_ID_KEY: "short" })).toBeNull();
    const s = (await sealerFor({ LEADS_KEY: NEW, LEADS_KEY_OLD: "short" }))!;
    expect(await s.open(await s.seal("x"))).toBe("x");
  });
});
