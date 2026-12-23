import { beforeEach, describe, expect, it, vi } from "vitest";
import { patchLead } from "../../../lib/leads/lead-patch";
import { sealer } from "@/lib/seal";
import { subjectExport } from "@/lib/admin/subject-export";
import { leadsCsv, ledger, merge, stats } from "../../../lib/leads/lead-crm";
import { goneQuiet, inFilter, needsMe, nextStep, stageLabel } from "../../../lib/leads/lead-desk";
import { leadHistory, leadView } from "../../../lib/leads/lead-view";
import { readLead, writeLead } from "../../../lib/leads/lead-store";
import {
  ABANDON_MAIL,
  applyLeadEvent,
  cadenceOf,
  isClosed,
  isLate,
  leadSummary,
  outcomeOf,
  stalledAt,
  STAGES,
  type Lead,
  type LeadEvent,
  type Stage,
} from "../../../lib/leads/leads";
import { campaignOf, inAudience } from "../../../lib/leads/mail/campaigns";
import { replyOwed } from "../../../lib/leads/reply-owed";
import { wantsCrew, wantsFolder } from "../../../lib/leads/sync/drive-sync";
import { DAY_MS } from "@/lib/time-zone";
import { FakeKV, LEADS_KEY } from "../../backend/fakes";

/* A lead's outcome apart from its stage (lib/flags/leadrules.ts): it closes the lead everywhere stage Lost does. Fake people only. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));

const s = (await sealer(LEADS_KEY))!;
const EMAIL = "maya@example.test";
const NOW = Date.now();
const day = (n: number) => new Date(NOW + n * DAY_MS).toISOString();
const ev = (kind: LeadEvent["kind"], note?: string, n = -20, ref?: string): LeadEvent => ({ at: day(n), kind, ...(note ? { note } : {}), ...(ref ? { ref } : {}) });
const lead = (o: Partial<Lead> = {}): Lead => ({
  email: EMAIL,
  name: "Maya Ortiz",
  stage: "Quoted",
  stageAt: day(-20),
  firstAt: day(-30),
  lastAt: day(-20),
  unread: false,
  events: [ev("inquiry", undefined, -30, "m1"), ev("replied", "Your quote", -20, "g1")],
  ...o,
});

let kv: FakeKV;
let id: string;
const patch = async (body: Record<string, unknown>) => {
  const r = await patchLead(kv as never, s, { id, ...body });
  return "error" in r ? r : r.lead;
};
beforeEach(async () => {
  flag.on = true;
  kv = new FakeKV();
  id = await s.id(EMAIL);
  await writeLead(kv as never, s, id, lead());
});

describe("setting an outcome", () => {
  it("keeps the stage, writes a line, and clearing it reopens the lead there", async () => {
    const no = (await patch({ outcome: "declined" })) as Lead;
    expect(no).toMatchObject({ stage: "Quoted", stageAt: day(-20), outcome: "declined" });
    expect(no.outcomeAt).toBeTruthy();
    expect(no.events.at(-1)).toMatchObject({ kind: "outcome", note: "declined" });
    // The same again changes nothing.
    expect(((await patch({ outcome: "declined" })) as Lead).events).toHaveLength(no.events.length);
    const open = (await patch({ outcome: null })) as Lead;
    expect(open.stage).toBe("Quoted");
    expect(open).not.toHaveProperty("outcome");
    expect(open).not.toHaveProperty("outcomeAt");
    expect(open.events.at(-1)).toMatchObject({ kind: "outcome", note: "" });
    expect(await patch({ outcome: "won" })).toMatchObject({ status: 400 });
  });

  it("is what a move to Lost becomes; a hand stage move reopens", async () => {
    expect(await patch({ stage: "Lost" })).toMatchObject({ stage: "Quoted", outcome: "lost" });
    const open = await patch({ stage: "Replied" });
    expect(open).toMatchObject({ stage: "Replied" });
    expect(open).not.toHaveProperty("outcome");
  });

  it("with the flag off is not taken, a stored one still closes, and a stage move still reopens", async () => {
    flag.on = false;
    expect(await patch({ outcome: "lost" })).not.toHaveProperty("outcome");
    expect(await patch({ stage: "Lost" })).toMatchObject({ stage: "Lost" });
    await writeLead(kv as never, s, id, lead({ outcome: "lost", outcomeAt: day(-1) }));
    const stored = leadSummary((await readLead(kv as never, s, id))!);
    expect(isClosed(stored)).toBe(true);
    expect(needsMe(stored)).toBe(false);
    expect(await patch({ stage: "Replied" })).not.toHaveProperty("outcome");
    await writeLead(kv as never, s, id, lead({ outcome: "lost", outcomeAt: day(-1) }));
    const open = await patch({ outcome: null });
    expect(open).toMatchObject({ stage: "Quoted" });
    expect(open).not.toHaveProperty("outcome");
  });

  it("one he turned down is never in a campaign; one who said no still is", () => {
    const mini = campaignOf("mini-session")!;
    expect(inAudience(mini, leadSummary(lead({ outcome: "lost" })), NOW)).toBe(true);
    expect(inAudience(mini, leadSummary(lead({ outcome: "declined" })), NOW)).toBe(false);
    expect(inAudience(mini, leadSummary(lead({ stage: "Delivered", outcome: "declined" })), NOW)).toBe(false);
  });

  it("reads as won from the stage alone", () => {
    expect(outcomeOf(lead({ stage: "Shot" }))).toBe("won");
    expect(outcomeOf(lead({ stage: "Shot", outcome: "lost" }))).toBe("lost");
    expect(outcomeOf(lead())).toBeUndefined();
    expect([stageLabel(lead()), stageLabel(lead({ outcome: "lost" })), stageLabel(lead({ outcome: "declined" }))]).toEqual([
      "Quoted",
      "Lost at Quoted",
      "Declined at Quoted",
    ]);
  });
});

describe("what arrives on a closed lead", () => {
  const no = lead({ outcome: "lost", outcomeAt: day(-5), quoteYes: day(-6) });
  const arrive = (kind: LeadEvent["kind"], base = no) => applyLeadEvent(base, EMAIL, { event: ev(kind, undefined, 0, "new") });

  it("a new inquiry opens it, as it opens a Lost one", () => {
    const l = arrive("inquiry");
    expect(l.stage).toBe("Inquiry");
    for (const k of ["outcome", "outcomeAt", "quoteYes"]) expect(l).not.toHaveProperty(k);
  });

  it.each(["call", "booking", "download", "wrote", "payment"] as const)("a %s moves it no more than it moves a Lost one", (kind) => {
    expect(arrive(kind)).toMatchObject({ stage: "Quoted", outcome: "lost" });
    expect(arrive(kind, lead({ stage: "Lost" })).stage).toBe("Lost");
  });

  it("his own mail saying no does not move an inquiry to Replied", () => {
    expect(arrive("replied", lead({ stage: "Inquiry", outcome: "declined" }))).toMatchObject({ stage: "Inquiry", outcome: "declined" });
  });

  it("someone who left the booking and was closed gets no follow-up mail", () => {
    const left = lead({ stage: "Inquiry", abandoned: { slug: "portraits", at: day(-0.1) } });
    const shut = applyLeadEvent(left, EMAIL, { event: ev("outcome", "declined", 0), outcome: "declined" });
    expect(shut).not.toHaveProperty("abandoned");
    const mail: LeadEvent = { ...ev("mail", "x", 0), mail: { to: "client", kind: ABANDON_MAIL } };
    expect(applyLeadEvent(shut, EMAIL, { event: mail })).toBe(shut);
  });
});

describe("a closed lead is wherever a Lost one is, at every stage", () => {
  const extra: Partial<Lead> = { when: day(3), quote: 900, unread: true, flags: ["no-deposit"] };
  it.each(STAGES.filter((x) => x !== "Lost"))("%s", (stage) => {
    const was = leadSummary(lead({ ...extra, stage: "Lost" }));
    const now = leadSummary(lead({ ...extra, stage, outcome: "lost", outcomeAt: day(-1) }));
    // Without the flags, whose steps come first.
    const bare = (l: typeof now) => ({ ...l, flags: undefined });
    for (const f of ["needs", "open", "upcoming", "snoozed", ...STAGES] as const) expect([f, inFilter(now, f)]).toEqual([f, inFilter(was, f)]);
    expect(nextStep(bare(now))).toBe(nextStep(bare(was)));
    expect(isLate(now, NOW)).toBe(false);
    expect(goneQuiet([{ ...now, when: undefined, unread: false }], NOW)).toEqual([]);
    expect(replyOwed([now], NOW)).toEqual([]);
    expect([wantsFolder(now), wantsCrew(now)]).toEqual([false, false]);
    for (const c of ["mini-session", "spring", "testimonial"])
      expect(inAudience(campaignOf(c)!, now, NOW)).toBe(inAudience(campaignOf(c)!, was, NOW));
  });

  it("a quote's nudges, its snooze and the call sheet stop", () => {
    const no = lead({ outcome: "lost", snoozeUntil: day(-1), ifNoReply: true });
    expect(needsMe(leadSummary(lead({ snoozeUntil: day(-1), ifNoReply: true })))).toBe(true);
    expect(needsMe(leadSummary(no))).toBe(false);
    expect(cadenceOf(no, NOW)).toBeNull();
    expect(leadSummary(no)).not.toHaveProperty("outcomeAt");
    const booked = lead({ stage: "Confirmed", when: day(3), plan: { brief: "x" } });
    expect(leadView(booked, leadSummary(booked), [], NOW).primary?.label).toBe("Send call sheet");
    const off = { ...booked, outcome: "lost" as const };
    expect(leadView(off, leadSummary(off), [], NOW).primary).toBeNull();
    expect(leadHistory(off)).toContain("Stage: Lost at Confirmed.");
  });
});

describe("the numbers", () => {
  it("count it as they count a Lost one", () => {
    for (const stage of ["Quoted", "Confirmed", "Delivered"] as Stage[]) {
      const pick = (l: Lead) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- where it stalled is the one thing that differs
        const { dropped, ...rest } = stats([l], NOW);
        return rest;
      };
      const no = lead({ stage, outcome: "lost", quote: 900, lostReason: "Price" });
      expect(pick(no)).toEqual(pick(lead({ stage: "Lost", quote: 900, lostReason: "Price" })));
      expect(ledger([no], NOW).outstanding).toBe(0);
    }
    expect(ledger([lead({ stage: "Confirmed", quote: 900 })], NOW).outstanding).toBe(900);
  });

  it("say where they dropped off, an old Lost one from its log", () => {
    const old = lead({ stage: "Lost", events: [ev("inquiry"), ev("stage", "Quoted"), ev("stage", "Lost")] });
    const all = [lead({ outcome: "lost" }), lead({ outcome: "declined" }), old, lead({ stage: "Inquiry", outcome: "declined" }), lead({ stage: "Lost" }), lead()];
    expect(stats(all, NOW).dropped).toEqual([
      { stage: "Inquiry", lost: 0, declined: 1 },
      { stage: "Quoted", lost: 2, declined: 1 },
      { stage: "Not recorded", lost: 1, declined: 0 },
    ]);
    flag.on = false;
    expect(stats(all, NOW)).not.toHaveProperty("dropped");
  });

  it("read the last stage before Lost", () => {
    const at = (...e: LeadEvent[]) => stalledAt(e);
    expect(at(ev("inquiry"), ev("replied"), ev("stage", "Lost"))).toBe("Replied");
    expect(at(ev("inquiry"), ev("call"), ev("inquiry"), ev("stage", "Lost"))).toBe("Call booked");
    // Lost, came back, lost again.
    expect(at(ev("stage", "Quoted"), ev("stage", "Lost"), ev("inquiry"), ev("stage", "Lost"))).toBe("Inquiry");
    expect(at(ev("stage", "Quoted"), ev("stage", "Lost"), ev("stage", "Lost"), ev("booking"))).toBe("Quoted");
    expect(at(ev("added"), ev("stage", "Lost"))).toBeUndefined();
    expect(at(ev("stage", "Quoted"))).toBeUndefined();
  });
});

describe("merge", () => {
  const other = (o: Partial<Lead>) => lead({ email: "m2@example.test", events: [], ...o });
  it.each<[string, Lead, Lead, Partial<Lead>]>([
    ["the other is closed", lead({ stage: "Replied" }), other({ outcome: "lost", outcomeAt: day(-1) }), { stage: "Replied" }],
    ["this one is closed", lead({ outcome: "lost", outcomeAt: day(-1) }), other({ stage: "Replied" }), { stage: "Replied" }],
    ["both are", lead({ outcome: "lost" }), other({ stage: "Shot", outcome: "declined" }), { stage: "Quoted", outcome: "lost" }],
    ["an old Lost takes one with an outcome", lead({ stage: "Lost" }), other({ outcome: "declined" }), { stage: "Lost" }],
  ])("when %s", (_, into, from, want) => {
    const m = merge(into, from, day(0));
    expect({ stage: m.stage, outcome: m.outcome }).toEqual({ stage: want.stage, outcome: want.outcome });
    if (!want.outcome) for (const k of ["outcome", "outcomeAt"]) expect(m).not.toHaveProperty(k);
  });
});

describe("a person's own export", () => {
  it("carries the outcome", async () => {
    await patch({ outcome: "lost" });
    expect((await subjectExport(kv as never, s, EMAIL)).lead).toMatchObject({ stage: "Quoted", outcome: "lost", outcomeAt: expect.any(String) });
  });
});

describe("the CSV", () => {
  const last = (rows: string) => rows.trim().split("\r\n").map((r) => r.split(",").at(-1));
  it("ends with the outcome", () => {
    expect(last(leadsCsv([lead({ outcome: "declined" }), lead({ stage: "Shot" }), lead()]))).toEqual(["outcome", "declined", "won", ""]);
  });
  it("is as it was with the flag off, until an outcome is stored", () => {
    flag.on = false;
    expect(last(leadsCsv([lead()]))[0]).toBe("notes");
    expect(last(leadsCsv([lead({ outcome: "lost" })]))).toEqual(["outcome", "lost"]);
  });
});
