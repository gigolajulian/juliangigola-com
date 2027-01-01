import { describe, expect, it } from "vitest";
import { byTime, inkOn, leadLines, skyAt, timeline, type Line, type On } from "@/lib/leads/daylight";
import type { ClearRow } from "@/lib/leads/clear-order";
import type { LeadSummary } from "@/lib/leads/leads";

/* The sky behind a time, and who stands where on Today's line. Fake people only. */
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const sky = (iso: string) => skyAt(Date.parse(iso));

describe("the sky at a time", () => {
  it("is navy at 2 AM, blue after lunch, and orange at sunset in January and in June", () => {
    const night = sky("2027-01-02T02:00:00-08:00");
    expect(lum(night)).toBeLessThan(0.02);
    const noon = sky("2027-01-01T13:30:00-08:00");
    expect(noon[2]).toBeGreaterThan(noon[0]);
    expect(lum(noon)).toBeGreaterThan(0.3);
    for (const at of ["2027-01-01T17:01:00-08:00", "2027-06-21T20:31:00-07:00"]) {
      const [r, , b] = sky(at);
      expect(r).toBeGreaterThan(180);
      expect(r).toBeGreaterThan(b + 60);
    }
    // 5 PM in June is still day.
    expect(lum(sky("2027-06-21T17:00:00-07:00"))).toBeGreaterThan(0.3);
  });

  it("keeps the words at 4.5 to 1 every minute of the day, all year", () => {
    for (const day of ["2027-01-01", "2027-03-20", "2027-06-21", "2027-09-22"])
      for (let m = 0; m < 1440; m += 3) {
        const c = skyAt(Date.parse(`${day}T08:00:00Z`) + m * 6e4);
        const l = lum(c);
        expect(inkOn(c) === "#000" ? (l + 0.05) / 0.05 : 1.05 / (l + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
  });
});

const AT = Date.parse("2027-01-01T20:40:00-08:00");
const H = 3600e3;
const who = (id: string, hours: number, o: Partial<ClearRow> = {}, wrote = true) =>
  ({ l: { id, name: id, mail: { in: wrote, at: "" } }, reason: "", age: `${hours} h`, group: "Can still book", late: false, ms: AT - hours * H, ...o }) as ClearRow;
const on = (key: string, day: string, iso: string): On => ({ key, day, ms: Date.parse(iso), chip: {}, title: key, text: "" });
const names = (xs: Line[]) => xs.map((x) => (x.kind === "who" ? x.r.l.id : x.key));

describe("the line", () => {
  const rows = [who("ana", 1), who("bo", 7), who("bill", 1, { late: true, age: "6 d" }), who("last", 22), who("old", 24 * 20, { group: "Going cold" })];

  it("goes by when they wrote, and a late bill by its own day", () => {
    const t = timeline(rows, [], AT);
    expect(names(t.before)).toEqual(["bill", "last"]);
    expect(names(t.past)).toEqual(["bo", "ana"]);
    expect(names(t.cold)).toEqual(["old"]);
    expect(t.before[0].chip).toMatchObject({ top: "6 days", sub: "late" });
    expect(t.before[0].chip.ms).toBeUndefined();
    expect(t.before[1].chip).toEqual({ ms: AT - 22 * H, sub: "yesterday" });
    expect(byTime(rows, AT).map((r) => r.l.id)).toEqual(["bill", "last", "bo", "ana", "old"]);
  });

  it("never reads hours as days late", () => {
    expect(timeline([who("task", 30, { late: true })], [], AT).before[0].chip).toMatchObject({ top: "1 day", sub: "late" });
  });

  it("gives a step of his own no time and no sky", () => {
    expect(timeline([who("me", 2, {}, false)], [], AT).past[0].chip).toEqual({ top: "To do" });
  });

  it("puts what is over above now, the rest of today under it, and each day ahead on its own", () => {
    const t = timeline(rows, [on("night", "2027-01-01", "2027-01-01T22:00:00-08:00"), on("shoot", "2027-01-01", "2027-01-01T13:00:00-08:00"), on("sun", "2027-01-03", "2027-01-03T13:00:00-08:00"), on("sat", "2027-01-02", "2027-01-02T13:00:00-08:00"), on("gone", "2026-12-30", "2026-12-30T13:00:00-08:00")], AT);
    expect(names(t.past)).toEqual(["shoot", "bo", "ana"]);
    expect(names(t.later)).toEqual(["night"]);
    expect(t.ahead.map((d) => [d.day, names(d.lines)])).toEqual([["2027-01-02", ["sat"]], ["2027-01-03", ["sun"]]]);
  });
});

describe("leadLines", () => {
  const l = (id: string, daysAhead?: number, o: Partial<LeadSummary> = {}) =>
    ({ id, name: id, stage: "Confirmed", lastAt: new Date(AT - H).toISOString(), ...(daysAhead === undefined ? {} : { when: new Date(AT + daysAhead * 24 * H).toISOString() }), ...o }) as LeadSummary;
  const ids = (xs: { l: LeadSummary }[]) => xs.map((x) => x.l.id);

  it("puts who waits first, the next shoot first, and the last one shot first", () => {
    const t = leadLines([l("none"), l("waits", undefined, { lastAt: new Date(AT - 99 * H).toISOString() }), l("far", 9), l("near", 2), l("old", -20), l("last", -3)], AT, (x) => x.id === "waits");
    expect([ids(t.none), ids(t.coming), ids(t.shot)]).toEqual([["waits", "none"], ["near", "far"], ["last", "old"]]);
    expect(t.none[0].chip).toEqual({ top: "No date" });
    expect(t.coming[0].chip.ms).toBe(AT + 48 * H);
  });

  it("keeps a call ahead on the line, and never as shot once it is over", () => {
    const t = leadLines([l("ahead", 1, { stage: "Call booked" }), l("over", -1, { stage: "Call booked" })], AT, () => false);
    expect([ids(t.none), ids(t.coming), ids(t.shot)]).toEqual([["over"], ["ahead"], []]);
  });

  it("gives a day he set with no hour no sky", () => {
    expect(leadLines([l("day", undefined, { shootOn: "2099-05-05" })], AT, () => false).coming[0].chip).not.toHaveProperty("ms");
  });
});
