import { beforeEach, describe, expect, it, vi } from "vitest";
import { inFilter, needsMe, nextStep } from "@/lib/leads/lead-desk";
import { applyLeadEvent, leadSummary, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

/* A quote snoozed until they reply (lib/flags/leadrules.ts): it comes back on its day when they have not. Fake people only. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));
beforeEach(() => void (flag.on = true));

const EMAIL = "ana@example.test";
const day = (n: number) => new Date(Date.now() + n * DAY_MS).toISOString();
const sent = (n: number): LeadEvent => ({ at: day(n), kind: "replied", ref: `g${n}`, note: "Your quote" });
/** Quoted two days ago, so no nudge is due, and put off until yesterday. */
const quoted = (o: Partial<Lead> = {}): Lead => ({
  email: EMAIL,
  name: "Ana Ruiz",
  stage: "Quoted",
  stageAt: day(-2),
  firstAt: day(-9),
  lastAt: day(-2),
  unread: false,
  snoozeUntil: day(-1),
  ifNoReply: true,
  events: [sent(-2)],
  ...o,
});
const FOLLOW = "No reply: follow up";

describe("a quote whose snooze has run out", () => {
  it("is on Your move with its own step, on the list and on the lead page", () => {
    const l = quoted();
    expect(needsMe(leadSummary(l))).toBe(true);
    expect(inFilter(leadSummary(l), "needs")).toBe(true);
    expect(nextStep(leadSummary(l))).toBe(FOLLOW);
    expect(nextStep(l)).toBe(FOLLOW);
  });

  it.each<[string, Partial<Lead>]>([
    ["he mailed them since", { events: [sent(-2), sent(-0.5)] }],
    ["it is snoozed again", { snoozeUntil: day(3) }],
    ["the snooze is from before the quote", { stageAt: day(-0.5) }],
    ["it is not a quote", { stage: "Replied" }],
    ["it was never snoozed", { snoozeUntil: undefined, ifNoReply: undefined }],
    ["it was a plain snooze or the Done swipe", { ifNoReply: undefined }],
  ])("stays off it when %s", (_, o) => {
    const l = quoted(o);
    expect(needsMe(leadSummary(l))).toBe(false);
    expect(nextStep(leadSummary(l))).toBeNull();
    expect(nextStep(l)).toBeNull();
  });

  it("is a reply, not a follow-up, once they write", () => {
    const l = applyLeadEvent(quoted(), EMAIL, { event: { at: day(-0.2), kind: "wrote", ref: "g9" } });
    expect(l).not.toHaveProperty("snoozeUntil");
    expect(nextStep(leadSummary(l))).toBe("Reply");
  });

  it("gives way to a nudge that is due, on the list and on the lead page alike", () => {
    const l = quoted({ stageAt: day(-4), events: [sent(-4)] });
    expect(nextStep(leadSummary(l))).toBe("Nudge 1");
    expect(nextStep(l)).toBe("Nudge 1");
  });

  it("is only from the control that sets it: any other snooze, a wake or their mail drops it", () => {
    const snooze = (l: Lead, snoozeUntil: string, ifNoReply?: true) =>
      applyLeadEvent(l, EMAIL, { event: { at: day(0), kind: "snooze", note: snoozeUntil || "woken" }, snoozeUntil, ifNoReply });
    const plain = quoted({ ifNoReply: undefined });
    expect(snooze(plain, day(3), true)).toHaveProperty("ifNoReply", true);
    expect(snooze(quoted(), day(3))).not.toHaveProperty("ifNoReply");
    expect(snooze(quoted(), "", true)).not.toHaveProperty("ifNoReply");
    expect(applyLeadEvent(quoted(), EMAIL, { event: { at: day(0), kind: "wrote", ref: "g8" } })).not.toHaveProperty("ifNoReply");
  });

  it("changes nothing with the flag off", () => {
    flag.on = false;
    expect(needsMe(leadSummary(quoted()))).toBe(false);
    expect(nextStep(leadSummary(quoted()))).toBeNull();
  });
});
