import { expect, it } from "vitest";
import { touches } from "@/lib/leads/touch";
import type { LeadSummary } from "@/lib/leads/leads";

const now = Date.parse("2026-12-26T20:00:00Z");
const ago = (days: number) => new Date(now - days * 864e5).toISOString();
const lead = (id: string, days: number, o: Partial<LeadSummary> = {}) =>
  ({ id, name: id, email: `${id}@studio.test`, stage: "Delivered", stageAt: ago(days), firstAt: ago(days + 9), lastAt: ago(days), unread: false, ...o }) as LeadSummary;
const ids = (ls: LeadSummary[], off = new Map<string, string>()) => touches(ls, off, "2026-12-26", now).map((t) => t.l.id);

it("lists a licence that ends first, then reviews, then who has not been back", () => {
  expect(
    ids([lead("old", 170), lead("fresh", 3), lead("review", 9), lead("between", 90), lead("open", 9, { stage: "Shot" }), lead("bin", 9, { trashedAt: ago(1) }), lead("licence", 90, { licence: { use: "Web", end: "2027-01-02" } as never })]),
  ).toEqual(["licence", "review", "old"]);
});

it("leaves someone off until the day Done set, and brings them back on it", () => {
  expect(ids([lead("review", 9)], new Map([["review", "2026-12-27"]]))).toEqual([]);
  expect(ids([lead("review", 9)], new Map([["review", "2026-12-26"]]))).toEqual(["review"]);
});
