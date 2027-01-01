import { afterEach, beforeEach, expect, it, vi } from "vitest";

/* Daylight is what every device opens on, and a device that picked otherwise keeps its pick. */
const kept = new Map<string, string>();
const at = async (search = "", env?: string) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_DAYLIGHT", env);
  vi.stubGlobal("location", { search });
  return import("@/lib/flags/daylight");
};
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("is on for a device that never picked", async () => expect((await at()).daylightOn()).toBe(true));

it("stays off where Settings turned it off, and comes back on", async () => {
  const flag = await at();
  flag.setDaylight(false);
  expect(flag.daylightOn()).toBe(false);
  flag.setDaylight(true);
  expect(flag.daylightOn()).toBe(true);
});

it("takes the address and remembers it", async () => {
  expect((await at("?daylight=0")).daylightOn()).toBe(false);
  expect((await at()).daylightOn()).toBe(false);
});

it("rolls back for every device that has not picked", async () => {
  expect((await at("", "0")).daylightOn()).toBe(false);
  kept.set("jg-daylight", "1");
  expect((await at("", "0")).daylightOn()).toBe(true);
});
