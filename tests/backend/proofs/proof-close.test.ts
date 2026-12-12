import { describe, expect, it } from "vitest";
import { proofClosesAt } from "@/lib/proofs/proof-model";

const DAY = 864e5;
const made = "2026-12-12T20:00:00.000Z";

describe("proofClosesAt", () => {
  it("closes the default gallery a calendar month after it was made", () => {
    expect(proofClosesAt({ days: 14, createdAt: made }, Date.parse(made) + 2 * DAY)).toBe("2027-01-12T20:00:00.000Z");
  });
  it("never closes under a week from a late send", () => {
    const now = Date.parse(made) + 29 * DAY;
    expect(proofClosesAt({ days: 14, createdAt: made }, now)).toBe(new Date(now + 7 * DAY).toISOString());
  });
  it("counts days Julian set himself from the send", () => {
    const now = Date.parse(made) + DAY;
    expect(proofClosesAt({ days: 21, createdAt: made }, now)).toBe(new Date(now + 21 * DAY).toISOString());
  });
});
