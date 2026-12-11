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

  it("shows only the quote until he adds a nudge", () => {
    expect(cadenceOf({ stage: "Quoted", stageAt: at(0), events: [] }, t0 + 30 * D)).toEqual([
      { label: "Quote sent", at: at(0), state: "done" },
    ]);
  });

  it("marks the quote, then each nudge he added on its day, the first one due, then hit them up", () => {
    const c = cadenceOf({ stage: "Quoted", stageAt: at(0), events: [], nudges: [at(5), at(3)] }, t0 + 4 * D)!;
    expect(c.map((m) => [m.label, m.at, m.state, m.day])).toEqual([
      ["Quote sent", at(0), "done", undefined],
      ["Nudge 1", at(3), "due", at(3)],
      ["Nudge 2", at(5), "later", at(5)],
      ["Hit them up", at(12), "later", undefined],
    ]);
  });

  it("counts his mail on or after a nudge's day as sent, and starts again from their mail", () => {
    const sent = cadenceOf({ stage: "Quoted", stageAt: at(0), events: [ev("replied", 3.5)], nudges: [at(3), at(7)] }, t0 + 5 * D)!;
    expect(sent.slice(1).map((m) => [m.label, m.at, m.state])).toEqual([
      ["Nudge 1", at(3.5), "done"],
      ["Nudge 2", at(7), "later"],
      ["Hit them up", at(14), "later"],
    ]);
    const wrote = cadenceOf(
      { stage: "Quoted", stageAt: at(0), events: [ev("replied", 3.5), ev("wrote", 5)], nudges: [at(3), at(7)] },
      t0 + 6 * D,
    )!;
    expect(wrote[0]).toEqual({ label: "They wrote", at: at(5), state: "done" });
    expect(wrote.slice(1).map((m) => m.label)).toEqual(["Nudge 1", "Hit them up"]);
    expect(wrote[1]).toMatchObject({ at: at(7), state: "later" });
  });
});
