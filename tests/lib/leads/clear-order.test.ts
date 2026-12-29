import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSIONS } from "@/lib/booking/catalog";
import { clearOrder, COLD_DAYS, fitOf } from "@/lib/leads/clear-order";
import type { LeadSummary } from "@/lib/leads/leads";

/* The order Today is cleared in (lib/leads/clear-order.ts). Fake people only. 3 PM Pacific on Tuesday, December 22. */

const NOW = Date.parse("2026-12-22T23:00:00Z");
const DAY = 1440;
beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

const ago = (min: number) => new Date(NOW - min * 60e3).toISOString();
const wrote = (id: string, min: number, o: Partial<LeadSummary> = {}): LeadSummary =>
  ({ id, email: `${id}@example.test`, name: id, stage: "Inquiry", stageAt: ago(min), firstAt: ago(min), lastAt: ago(min), mail: { at: ago(min), in: true }, ...o }) as LeadSummary;
const bill = (lead: string, due: string) => ({ lead, date: "2026-12-01", b: { due }, lines: [{ desc: "Shoot", qty: 1, rate: 350 }], paid: 0 }) as never;
const order = (leads: LeadSummary[], due: { bills?: never[]; tasks?: never[] } = {}) =>
  clearOrder(leads, { bills: [], tasks: [], ...due }, NOW).map((r) => `${r.group}: ${r.l.id}`);

describe("clearOrder", () => {
  it("puts yesterday's inquiry over a month-old one, which goes last", () => {
    expect(order([wrote("month", 34 * DAY), wrote("yesterday", DAY + 60), wrote("now", 5), wrote("client", 60, { stage: "Confirmed" })])).toEqual([
      "Can still book: now",
      "Can still book: yesterday",
      "Clients and bills: client",
      "Going cold: month",
    ]);
  });

  it("goes cold at COLD_DAYS and not a minute before", () => {
    expect(order([wrote("edge", COLD_DAYS * DAY), wrote("under", COLD_DAYS * DAY - 1)])).toEqual(["Can still book: under", "Going cold: edge"]);
  });

  it("puts bills over clients, the oldest due first, and never calls a bill or a client cold", () => {
    const rows = [wrote("old", 40 * DAY, { stage: "Shot" }), wrote("b2", 30 * DAY, { stage: "Delivered" }), wrote("b1", 5, { stage: "Delivered" })];
    expect(order(rows, { bills: [bill("b2", "2026-12-08"), bill("b1", "2026-12-15")] })).toEqual(["Clients and bills: b2", "Clients and bills: b1", "Clients and bills: old"]);
  });

  it("keeps an old one he set a task on for today out of Going cold", () => {
    expect(order([wrote("a", 30 * DAY)], { tasks: [{ lead: "a", text: "Send the plan", due: "2026-12-22", late: false }] as never[] })).toEqual(["Can still book: a"]);
  });

  it("is red for a bill or a late task, not for an old mail", () => {
    const r = clearOrder([wrote("mail", 3 * DAY), wrote("owes", 5, { stage: "Delivered" })], { bills: [bill("owes", "2026-12-08")], tasks: [] }, NOW);
    expect(r.map((x) => x.late)).toEqual([false, true]);
  });
});

describe("fitOf", () => {
  it("reads the price from the catalog, his own quote first, and tells the model test from digitals", () => {
    expect(fitOf({ kind: "Portraits" })).toMatchObject({ name: SESSIONS.portraits.name, price: SESSIONS.portraits.from });
    expect(fitOf({ kind: "Portrait session", quote: 750 })?.price).toBe(750);
    expect(fitOf({ kind: "Model test" })?.name).toBe(SESSIONS["model-test"].name);
    expect(fitOf({ kind: "Agency digitals" })?.name).toBe(SESSIONS["studio-digitals"].name);
    expect(fitOf({ kind: "Wedding" })?.price).toBeNull();
    expect(fitOf({ kind: "Something else" })).toBeNull();
    expect(fitOf({})).toBeNull();
  });
});
