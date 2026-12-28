import { describe, expect, it } from "vitest";
import { answersLine, answersNote, budgetOf, budgetSaid, fits, KINDS, MINIMUM, money, monthPT, NOT_SURE, parseAnswers, STOPS, type Kind } from "@/lib/booking/call-questions";

const NOW = Date.parse("2026-12-22T20:00:00Z");

describe("the budget dial's stops", () => {
  it("goes by 100, 500, 1,000 and 2,500, and lands on every minimum", () => {
    expect(STOPS).toHaveLength(54);
    expect(STOPS.slice(14, 18)).toEqual([1900, 2000, 2500, 3000]);
    expect(STOPS.slice(40, 44)).toEqual([19000, 20000, 22500, 25000]);
    expect(STOPS.slice(-2)).toEqual([47500, 50000]);
    for (const min of Object.values(MINIMUM)) expect(STOPS).toContain(min);
    expect([money(500), money(20000), money(47500), money(50000)]).toEqual(["$500", "$20,000", "$47,500", "$50,000+"]);
  });
  it("goes to words and back, and an old range or nothing is not set", () => {
    for (const v of [...STOPS, NOT_SURE, null] as const) expect(budgetOf(budgetSaid(v))).toBe(v);
    expect(budgetSaid(null)).toBe("");
    for (const old of ["Under $2k", "$2k to $5k", "$10k and up", "$20,000+", undefined, 5000]) expect(budgetOf(old)).toBeNull();
  });
});

describe("fits", () => {
  it("takes a budget at the kind's own minimum and turns away the stop under it", () => {
    for (const [kind, min] of Object.entries(MINIMUM) as [Kind, number][]) {
      expect(fits(kind, min)).toBe(true);
      expect(fits(kind, STOPS[STOPS.indexOf(min) - 1])).toBe(false);
    }
  });
  it("takes any budget with no minimum, and Not sure yet always", () => {
    expect(fits("Editorial", 500) && fits("Cover art", 500)).toBe(true);
    for (const k of KINDS) expect(fits(k, null)).toBe(true);
  });
});

describe("parseAnswers", () => {
  it("keeps what was offered", () => {
    const a = { kind: "Wedding", budget: "$1,500", when: "Later" };
    expect(parseAnswers(a)).toEqual(a);
    expect(parseAnswers({ budget: NOT_SURE })).toEqual({ budget: NOT_SURE });
    for (const budget of ["$20,000", "$47,500", "$50,000+"]) expect(parseAnswers({ budget })).toEqual({ budget });
    // the last stop of a page opened before the dial went to $50,000
    expect(parseAnswers({ budget: "$20,000+" })).toEqual({ budget: "$20,000+" });
  });
  it("drops anything else, each answer on its own", () => {
    expect(parseAnswers({ kind: "Event", budget: "$1,234", when: "<b>now</b>" })).toEqual({ kind: "Event" });
    for (const bad of [undefined, null, "Event", 3, [], {}, { kind: ["Event"], budget: 1500, when: {} }]) expect(parseAnswers(bad)).toBeUndefined();
  });
});

describe("the answers in words", () => {
  it("names the month, in Pacific time, since it is read later", () => {
    const a = { kind: "Brand campaign", budget: "$5,000", when: "Next month" } as const;
    expect(answersNote(a, NOW)).toBe("For: Brand campaign\nBudget: $5,000\nWhen: Next month (January)");
    expect(answersLine(a, NOW)).toBe("Brand campaign, $5,000, next month (Jan)");
    // 11 PM on December 31 in San Jose is already January in UTC
    expect(monthPT(Date.parse("2027-01-01T07:00:00Z"))).toBe("2026-12");
  });
  it("uses the month the page showed when it is within one of the server's, else its own clock", () => {
    // shown at 11:59 PM on December 31, sent after midnight
    const later = Date.parse("2027-01-01T08:01:00Z");
    const said = (month: unknown, now = later) => answersNote(parseAnswers({ when: "Next month", month }, now)!, now);
    expect(said("2026-12")).toBe("When: Next month (January)");
    for (const bad of ["2026-11", "2030-01", "x", 12, undefined]) expect(said(bad)).toBe("When: Next month (February)");
    expect(parseAnswers({ month: "2027-01" }, later)).toBeUndefined();
  });
  it("leaves out what was not answered", () => {
    expect(answersNote({ when: "No date yet" }, NOW)).toBe("When: No date yet");
    expect(answersLine({ kind: "Event", budget: NOT_SURE }, NOW)).toBe("Event, budget not sure yet");
  });
});
