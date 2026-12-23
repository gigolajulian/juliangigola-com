import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadSummary } from "@/lib/leads/leads";
import { yourMove } from "@/lib/leads/your-move";

/* Your move by time (lib/leads/your-move.ts). Fake people only. 3 PM Pacific on Tuesday, December 22. */

const NOW = Date.parse("2026-12-22T23:00:00Z");
beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

const ago = (min: number) => new Date(NOW - min * 60e3).toISOString();
/** They wrote `min` minutes ago and he has not answered. */
const wrote = (id: string, min: number, o: Partial<LeadSummary> = {}): LeadSummary =>
  ({ id, email: `${id}@example.test`, name: id, stage: "Replied", stageAt: ago(min), firstAt: ago(min), lastAt: ago(min), mail: { at: ago(min), in: true }, ...o }) as LeadSummary;
const quiet = (id: string, o: Partial<LeadSummary> = {}) => wrote(id, 120, { mail: { at: ago(120), in: false } as never, ...o });
const bill = (lead: string, due: string, rate = 2200) => ({ lead, date: "2026-12-01", b: { due }, lines: [{ desc: "Shoot", qty: 1, rate }], paid: 0 }) as never;
const ids = (g: ReturnType<typeof yourMove>) => Object.fromEntries(g.map(([n, r]) => [n, r.map((x) => x.l.id)]));

describe("yourMove", () => {
  it("groups by when they last wrote, newest first, and leaves empty groups out", () => {
    const g = yourMove([wrote("noon", 180), wrote("now", 5), wrote("dawn", 14 * 60), wrote("eve", 16 * 60), wrote("hour", 59)], {}, NOW);
    // 14 h back is 1 AM the same Pacific day; 16 h back is 11 PM the day before.
    expect(ids(g)).toEqual({ "Last hour": ["now", "hour"], Today: ["noon", "dawn"], Yesterday: ["eve"] });
    expect(g[0][1][0].age).toBe("5 min");
  });

  it("puts late ones first, the longest wait on top", () => {
    const g = yourMove(
      [wrote("new", 5), wrote("late", 4 * 1440, { stage: "Inquiry" }), wrote("later", 6 * 1440, { stage: "Inquiry" }), quiet("owes")],
      { bills: [bill("owes", "2026-12-17")] },
      NOW,
    );
    expect(g[0][0]).toBe("Late");
    expect(ids(g)).toEqual({ Late: ["later", "owes", "late"], "Last hour": ["new"] });
    expect(g[0][1][1]).toMatchObject({ reason: "$2,200 is late", age: "5 d" });
  });

  it("shows a lead once, however many things are on it", () => {
    const g = yourMove(
      [wrote("a", 5)],
      { bills: [bill("a", "2026-12-16", 900), bill("a", "2026-12-18", 100)], tasks: [{ lead: "a", text: "Book the studio", due: "2026-12-20", late: true }] },
      NOW,
    );
    expect(ids(g)).toEqual({ Late: ["a"] });
    expect(g[0][1][0].reason).toBe("$1,000 is late");
  });

  it("brings in a lead for a task due today or late, never for one still to come", () => {
    const task = (due: string) => yourMove([quiet("a")], { tasks: [{ lead: "a", text: "Book the studio", due, late: due < "2026-12-22" }] }, NOW);
    expect(ids(task("2026-12-20"))).toEqual({ Late: ["a"] });
    expect(ids(task("2026-12-22"))).toEqual({ Today: ["a"] });
    expect(task("2026-12-20")[0][1][0].reason).toBe("Book the studio");
    expect(task("2026-12-23")).toEqual([]);
  });

  it("gives the reason as the desk's next step, with their words when they wrote", () => {
    expect(yourMove([wrote("a", 5, { snippet: "Could we add makeup?" })], {}, NOW)[0][1][0].reason).toBe("Reply: Could we add makeup?");
    expect(yourMove([wrote("a", 5)], {}, NOW)[0][1][0].reason).toBe("Reply");
  });

  it("leaves out leads that wait on them, are put off or are put aside", () => {
    const off = { snoozeUntil: new Date(NOW + 864e5).toISOString() };
    expect(yourMove([quiet("a"), wrote("b", 5, off), wrote("c", 5, { archivedAt: ago(1) })], { bills: [bill("b", "2026-12-16")] }, NOW)).toEqual([]);
  });

  it("holds the lead open beside it, until it is put off", () => {
    expect(ids(yourMove([quiet("a")], {}, NOW, "a"))).toEqual({ Today: ["a"] });
    expect(yourMove([quiet("a", { snoozeUntil: new Date(NOW + 864e5).toISOString() })], {}, NOW, "a")).toEqual([]);
  });
});
