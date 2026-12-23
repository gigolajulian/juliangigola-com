import { beforeEach, expect, it, vi } from "vitest";
import { handYou, takeYou } from "@/lib/booking/handoff";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
});

it("hands the name and email over once", () => {
  handYou("Noor Vale", "noor@example.com");
  expect(takeYou()).toEqual({ name: "Noor Vale", email: "noor@example.com" });
  expect(takeYou()).toEqual({});
});

it("nothing stored, or something broken, is nothing", () => {
  expect(takeYou()).toEqual({});
  kept.set("jg-you", "{not json");
  expect(takeYou()).toEqual({});
  kept.set("jg-you", '{"name":4}');
  expect(takeYou()).toEqual({});
});
