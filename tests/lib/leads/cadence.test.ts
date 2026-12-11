import { describe, expect, it } from "vitest";
import { cadenceOf, type LeadEvent } from "@/lib/leads/leads";

const D = 86400e3;
const t0 = Date.parse("2026-12-01T18:00:00Z");
const at = (d: number) => new Date(t0 + d * D).toISOString();
const ev = (kind: LeadEvent["kind"], d: number): LeadEvent => ({ kind, at: at(d) });

describe("cadenceOf", () => {
  it("is null off a quote", () => {
    expect(cadenceOf({ stage: "Replied", stageAt: at(0), events: [] }, t0)).toBeNull();
  });

  it("marks the quote, then nudges on days 3, 7 and 14 and the lost ask, the first one due", () => {
    const c = cadenceOf({ stage: "Quoted", stageAt: at(0), events: [] }, t0 + 4 * D)!;
    expect(c.map((m) => [m.label, m.at, m.state])).toEqual([
      ["Quote sent", at(0), "done"],
      ["Nudge 1", at(3), "due"],
      ["Nudge 2", at(7), "later"],
      ["Last nudge", at(14), "later"],
      ["Mark as lost?", at(21), "later"],
    ]);
  });

  it("counts his nudges as done and starts again from their mail", () => {
    const sent = cadenceOf({ stage: "Quoted", stageAt: at(0), events: [ev("replied", 3)] }, t0 + 5 * D)!;
    expect(sent.slice(1, 3).map((m) => [m.label, m.state])).toEqual([["Nudge 1", "done"], ["Nudge 2", "later"]]);
    const wrote = cadenceOf({ stage: "Quoted", stageAt: at(0), events: [ev("replied", 3), ev("wrote", 5)] }, t0 + 6 * D)!;
    expect(wrote[0]).toEqual({ label: "They wrote", at: at(5), state: "done" });
    expect(wrote[1]).toEqual({ label: "Nudge 1", at: at(8), state: "later" });
  });
});
