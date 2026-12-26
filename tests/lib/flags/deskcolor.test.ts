import { afterEach, beforeEach, expect, it, vi } from "vitest";

/* The desk in color is what every device opens on, and a device that picked otherwise keeps its pick. */
const kept = new Map<string, string>();
const at = async (search = "", env?: string) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_DESKCOLOR", env);
  vi.stubGlobal("location", { search });
  return import("@/lib/flags/deskcolor");
};
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("is on for a device that never picked", async () => expect((await at()).deskColorOn()).toBe(true));

it("stays off where Settings turned it off, and comes back on", async () => {
  const flag = await at();
  flag.setDeskColor(false);
  expect(flag.deskColorOn()).toBe(false);
  flag.setDeskColor(true);
  expect(flag.deskColorOn()).toBe(true);
});

it("takes the address and remembers it", async () => {
  expect((await at("?deskcolor=0")).deskColorOn()).toBe(false);
  expect((await at()).deskColorOn()).toBe(false);
});

it("rolls back for every device that has not picked", async () => {
  expect((await at("", "0")).deskColorOn()).toBe(false);
  kept.set("jg-deskcolor", "1");
  expect((await at("", "0")).deskColorOn()).toBe(true);
});
