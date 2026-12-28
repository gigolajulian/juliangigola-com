import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { SESSIONS } from "@/lib/booking/catalog";

describe("the booking's photos", () => {
  it("are files on the site, eight or more, an even count, and none twice, for every session paid online", () => {
    const lists = Object.values(SESSIONS).filter((s) => s.photos);
    expect(lists.map((s) => s.slug).sort()).toEqual(["graduation", "headshots", "model-test", "portraits", "studio-digitals"]);
    for (const { photos } of lists) {
      expect(new Set(photos).size).toBe(photos!.length);
      expect(photos!.length).toBeGreaterThanOrEqual(8); // fewer, and a column shows one twice at once
      expect(photos!.length % 2).toBe(0);
      for (const p of photos!) expect(existsSync(`public${p}`), p).toBe(true);
    }
  });
});
