import { describe, expect, it } from "vitest";
import { applyLeadEvent } from "@/lib/leads/leads";

/* The Leads desk on the phone: Done snoozes a lead for 30 days. A new message from them wakes it. */

const DAY = 86_400_000;
const email = "ana@example.com";
const snoozed = () => {
  const l = applyLeadEvent(null, email, { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } });
  return applyLeadEvent(l, email, { event: { at: "2026-12-02T10:00:00Z", kind: "snooze" }, snoozeUntil: new Date(Date.parse("2026-12-02T10:00:00Z") + 30 * DAY).toISOString() });
};

describe("a snoozed lead", () => {
  it("is asleep for the 30 days Done sets", () => {
    expect(snoozed().snoozeUntil).toBe("2027-01-01T10:00:00.000Z");
  });

  it("wakes, and is unread, when they write", () => {
    const l = applyLeadEvent(snoozed(), email, { event: { at: "2026-12-05T09:00:00Z", kind: "wrote" } });
    expect(l.snoozeUntil).toBeUndefined();
    expect(l.unread).toBe(true);
  });

  it("wakes when they send a new inquiry", () => {
    const l = applyLeadEvent(snoozed(), email, { event: { at: "2026-12-05T09:00:00Z", kind: "inquiry" } });
    expect(l.snoozeUntil).toBeUndefined();
  });

  it("stays asleep when it is my own reply that goes out", () => {
    const l = applyLeadEvent(snoozed(), email, { event: { at: "2026-12-05T09:00:00Z", kind: "replied" } });
    expect(l.snoozeUntil).toBe("2027-01-01T10:00:00.000Z");
  });

  it("Undo, a snooze of nothing, clears it", () => {
    const l = applyLeadEvent(snoozed(), email, { event: { at: "2026-12-02T10:01:00Z", kind: "snooze", note: "woken" }, snoozeUntil: "" });
    expect(l.snoozeUntil).toBeUndefined();
  });
});
