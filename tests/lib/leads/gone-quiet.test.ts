import { expect, it } from "vitest";
import { goneQuiet } from "@/lib/leads/lead-desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

/* Gone quiet: his mail was the last word, three days or more ago, and the lead is still open. Fake people only. */

const AT = Date.parse("2026-12-15T18:00:00Z");
const ago = (ms: number) => new Date(AT - ms).toISOString();
const lead = (id: string, o: Partial<LeadSummary> & { out?: number; inn?: number } = {}): LeadSummary => {
  const { out, inn, ...rest } = o;
  return {
    id,
    email: `${id}@example.com`,
    name: id,
    stage: "Replied",
    stageAt: ago(10 * DAY_MS),
    firstAt: ago(10 * DAY_MS),
    lastAt: ago(10 * DAY_MS),
    unread: false,
    ...(inn !== undefined ? { mail: { in: true, at: ago(inn) } } : { mail: { in: false, at: ago(out ?? 4 * DAY_MS) } }),
    ...rest,
  } as LeadSummary;
};
const ids = (ls: LeadSummary[]) => goneQuiet(ls, AT).map((l) => l.id);

it("counts from three days exactly", () => {
  expect(ids([lead("on", { out: 3 * DAY_MS }), lead("under", { out: 3 * DAY_MS - 1 })])).toEqual(["on"]);
});

it("ends when they wrote last, or when there is no mail at all", () => {
  expect(ids([lead("they", { inn: 5 * DAY_MS }), lead("none", { mail: undefined })])).toEqual([]);
});

it("leaves out closed, booked, set aside, snoozed, upcoming and test leads", () => {
  expect(
    ids([
      lead("lost", { stage: "Lost" }),
      lead("confirmed", { stage: "Confirmed" }),
      lead("delivered", { stage: "Delivered" }),
      lead("archived", { archivedAt: ago(DAY_MS) }),
      lead("trashed", { trashedAt: ago(DAY_MS) }),
      lead("snoozed", { snoozeUntil: new Date(AT + DAY_MS).toISOString() }),
      lead("call", { stage: "Call booked", when: new Date(AT + DAY_MS).toISOString() }),
      lead("test", { name: "TEST Ana" }),
    ]),
  ).toEqual([]);
});

it("brings back a lead whose snooze has run out", () => {
  expect(ids([lead("woke", { snoozeUntil: ago(DAY_MS) })])).toEqual(["woke"]);
});

it("lists the longest silence first", () => {
  expect(ids([lead("old", { out: 9 * DAY_MS }), lead("new", { out: 3 * DAY_MS }), lead("mid", { out: 5 * DAY_MS })])).toEqual([
    "old",
    "mid",
    "new",
  ]);
});
