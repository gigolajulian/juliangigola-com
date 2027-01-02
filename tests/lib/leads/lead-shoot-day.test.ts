import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "@/app/api/contract/route";
import { subjectExport } from "@/lib/admin/subject-export";
import { draft, fillContract, writeContract } from "@/lib/contracts/contract";
import { appendLog } from "@/lib/leads/activity-log";
import { callSheet, fillTemplate, leadsCsv, ledger, merge } from "@/lib/leads/lead-crm";
import { goneQuiet, groupAt, inFilter } from "@/lib/leads/lead-desk";
import { patchLead } from "@/lib/leads/lead-patch";
import { readLead, recordLead, writeLead } from "@/lib/leads/lead-store";
import { leadView } from "@/lib/leads/lead-view";
import { leadSummary, paperDue, type Change, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { sessionLabel, shootIso } from "@/lib/leads/shoot-day";
import { folderName } from "@/lib/leads/sync/drive-sync";
import { sealer } from "@/lib/seal";
import { DAY_MS } from "@/lib/time-zone";
import { FakeEmail, FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../../backend/fakes";

/* A shoot date set by hand (lib/leads/shoot-day.ts): its own field, never a booking's. Fake people only. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));
const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../../backend/fakes")).cloudflareMock(ctx));

const s = (await sealer(LEADS_KEY))!;
const EMAIL = "maya@example.test";
const NOW = Date.now();
const iso = (n: number) => new Date(NOW + n * DAY_MS).toISOString();
const ev = (n: number, kind: LeadEvent["kind"], o: Partial<LeadEvent> = {}): LeadEvent => ({ at: iso(n), kind, ...o });
const asked = [ev(-9, "inquiry", { ref: "m1" }), ev(-8, "stage", { note: "Quoted" })];
const deposit = ev(-1, "payment", { ref: "pi_1", amount: 200, note: "Deposit" });
const base = (o: Partial<Lead> = {}): Lead => ({
  email: EMAIL,
  name: "Maya Ortiz",
  stage: "Quoted",
  stageAt: iso(-8),
  firstAt: iso(-9),
  lastAt: iso(-8),
  unread: false,
  quote: 900,
  events: asked,
  ...o,
});
const DAY = iso(20).slice(0, 10);

let kv: FakeKV;
let id: string;
const put = (o: Partial<Lead> = {}) => writeLead(kv as never, s, id, base(o));
const patch = async (body: Record<string, unknown>) => {
  const r = await patchLead(kv as never, s, { id, ...body });
  return "error" in r ? r : r.lead;
};
const arrive = async (c: Change) => {
  await recordLead({ INBOX: kv as never, LEADS_KEY }, EMAIL, c);
  return (await readLead(kv as never, s, id))!;
};
beforeEach(async () => {
  flag.on = true;
  kv = new FakeKV();
  id = await s.id(EMAIL);
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY, CLIENT_EMAIL: new FakeEmail(), EMAIL: new FakeEmail() };
});

describe("the shoot date set by hand", () => {
  it("is set, changed and cleared, never as a booking's time, and opens Confirmed with a deposit", async () => {
    await put({ events: [...asked, deposit] });
    const set = (await patch({ shootOn: DAY })) as Lead;
    expect(set).toMatchObject({ shootOn: DAY });
    expect(set).not.toHaveProperty("when");
    expect(set.events.at(-1)).toMatchObject({ kind: "edit", note: `shoot date ${DAY}` });
    expect(await patch({ shootOn: `${DAY}T14:30` })).toMatchObject({ shootOn: `${DAY}T14:30` });
    expect(await patch({ shootOn: null })).not.toHaveProperty("shootOn");
    expect(await patch({ stage: "Confirmed" })).toEqual({ error: "Confirmed needs a shoot date.", status: 409 });
    expect(await patch({ stage: "Confirmed", shootOn: DAY })).toMatchObject({ stage: "Confirmed", shootOn: DAY });
  });

  it.each(["2027-02-30", "2027-1-5", "tomorrow", `${DAY}T25:00`, `${DAY}T10:00:00Z`, 7])("refuses %s", async (shootOn) => {
    await put();
    expect(await patch({ shootOn })).toMatchObject({ status: 400 });
  });

  it("is an old screen's to lose, and is taken with the flag off too (Julian, 2027-01-01)", async () => {
    await put();
    expect(await patch({ shootOn: DAY, rev: 0 })).toMatchObject({ status: 409 });
    flag.on = false;
    expect(await patch({ shootOn: DAY })).toMatchObject({ shootOn: DAY });
  });

  it("does not stand over a live booking on the site, even one that has rolled off the lead, nor beside a later call", async () => {
    const booked = [...asked, ev(-2, "booking", { ref: "b1" })];
    const no = { error: "They booked on the site, so the shoot date is that booking's.", status: 409 };
    await put({ when: iso(10), events: booked });
    expect(await patch({ shootOn: DAY })).toEqual(no);
    await put({ when: iso(10), events: [] });
    await appendLog(kv as never, s, id, { email: EMAIL, name: "Maya" }, booked);
    expect(await patch({ shootOn: DAY })).toEqual(no);
    await put({ when: iso(3), events: [...booked, ev(-1, "call", { ref: "c1" })] });
    expect(await patch({ shootOn: DAY })).toEqual(no);
  });

  it("can be set after a call, a cancelled booking, one that has passed, or last job's", async () => {
    const summer = [ev(-200, "inquiry"), ev(-199, "booking", { ref: "b0" }), ev(-150, "stage", { note: "Delivered" }), ...asked];
    for (const o of [
      { when: iso(2), events: [...asked, ev(-1, "call", { ref: "c1" })] },
      { events: [...asked, ev(-3, "booking", { ref: "b1" }), ev(-2, "cancel", { ref: "cancel:b1" })] },
      { when: iso(-1), events: [...asked, ev(-3, "booking", { ref: "b1" })] },
      { when: iso(-180), events: summer },
    ]) {
      kv = new FakeKV();
      await put(o);
      expect(await patch({ shootOn: DAY })).toMatchObject({ shootOn: DAY });
    }
  });

  it("goes with a booking on the site, its cancel, and a new job", async () => {
    await put({ shootOn: DAY });
    const booked = await arrive({ event: ev(0, "booking", { ref: "b1" }), when: iso(12) });
    expect(booked).not.toHaveProperty("shootOn");
    expect(booked.when).toBe(iso(12));
    await put({ shootOn: DAY, when: iso(-1), events: [...asked, ev(-3, "booking", { ref: "b1" })] });
    expect(await arrive({ event: ev(0, "cancel", { ref: "cancel:b1" }) })).not.toHaveProperty("shootOn");
    for (const o of [{ stage: "Delivered" }, { stage: "Lost" }, { outcome: "lost" }] as Partial<Lead>[]) {
      kv = new FakeKV();
      await put({ shootOn: DAY, ...o });
      expect(await arrive({ event: ev(0, "inquiry", { ref: "m9" }) })).not.toHaveProperty("shootOn");
    }
  });

  it("goes when he opens a new job himself, and stays through a message mid-job and a step back", async () => {
    for (const o of [{ stage: "Delivered" }, { stage: "Lost" }, { outcome: "lost" }] as Partial<Lead>[]) {
      await put({ shootOn: DAY, quoteYes: iso(-1), ...o });
      const again = await patch({ stage: "Replied" });
      for (const k of ["shootOn", "quoteYes"]) expect(again).not.toHaveProperty(k);
    }
    for (const stage of ["Shot", "Invoiced", "Selecting"] as const) {
      kv = new FakeKV();
      await put({ shootOn: DAY, stage });
      expect(await arrive({ event: ev(0, "inquiry", { ref: "m9" }) })).toMatchObject({ shootOn: DAY, stage });
      expect(await patch({ stage: "Quoted" })).toMatchObject({ shootOn: DAY });
    }
  });

  it("stays through a call, that call's cancel, a second message, and an outcome", async () => {
    await put({ shootOn: DAY });
    const called = await arrive({ event: ev(0, "call", { ref: "c1" }), when: iso(2) });
    expect(called).toMatchObject({ shootOn: DAY, when: iso(2) });
    const off = await arrive({ event: ev(0, "cancel", { ref: "cancel:c1" }) });
    expect(off).toMatchObject({ shootOn: DAY });
    expect(off).not.toHaveProperty("when");
    expect(await arrive({ event: ev(0, "inquiry", { ref: "m2" }) })).toMatchObject({ shootOn: DAY });
    expect(await patch({ outcome: "lost" })).toMatchObject({ shootOn: DAY });
  });

  it("a merge keeps it, unless either record is booked on the site", () => {
    const other = base({ email: "m2@example.test", shootOn: DAY });
    expect(merge(base(), other, iso(0))).toHaveProperty("shootOn", DAY);
    const live = base({ when: iso(9), events: [...asked, ev(-2, "booking", { ref: "b1" })] });
    expect(merge(live, other, iso(0))).not.toHaveProperty("shootOn");
    expect(merge(other, live, iso(0))).not.toHaveProperty("shootOn");
  });

  it("never offers to cancel or refund anything", () => {
    const l = base({ stage: "Confirmed", shootOn: DAY, events: [...asked, ev(-3, "booking", { ref: "b1" }), ev(-2, "cancel", { ref: "cancel:b1" })] });
    expect(leadView(l, leadSummary(l), [], NOW)).toMatchObject({ booked: undefined, ahead: false });
  });
});

describe("where the desk reads it", () => {
  const l = base({ stage: "Confirmed", shootOn: "2027-01-10" });
  it("in words, with a time only when he gave one", () => {
    expect(sessionLabel(l)).toBe("Sun, Jan 10");
    expect(sessionLabel({ shootOn: "2027-07-11T14:30" })).toBe("Sun, Jul 11, 2:30 PM");
    expect(shootIso("2027-01-10T09:00")).toBe("2027-01-10T17:00:00.000Z");
    expect(shootIso("2027-07-10T09:00")).toBe("2027-07-10T16:00:00.000Z");
    expect(sessionLabel({ when: "2027-01-10T18:00:00Z" })).toBe("Sun, Jan 10, 10:00 AM");
  });

  it("on what he drafts, files and exports", async () => {
    expect(fillContract("{date}", l)).toBe("Sunday, January 10, 2027");
    expect(fillTemplate("{when}", l)).toBe("Sunday, January 10");
    expect(callSheet({ ...l, plan: {} }).body).toContain("for Sunday, January 10.");
    expect(folderName(l)).toBe("Maya Ortiz - 2027-01");
    expect(leadsCsv([l]).split("\r\n")[1]).toContain(`,${shootIso("2027-01-10")},`);
    expect(ledger([l], NOW).owed[0].when).toBe(shootIso("2027-01-10"));
    await put({ shootOn: DAY });
    expect((await subjectExport(kv as never, s, EMAIL)).lead).toHaveProperty("shootOn", DAY);
  });

  it("on the lists", () => {
    const soon = leadSummary(base({ stage: "Confirmed", contract: "Signed", release: "Signed", shootOn: iso(3).slice(0, 10), events: [ev(-5, "replied", { ref: "g1" })] }));
    expect(inFilter(soon, "upcoming")).toBe(true);
    expect(groupAt(NOW)(soon)).toBe("week");
    expect(paperDue({ ...soon, contract: undefined }, NOW)).toBe("contract");
    const quiet = leadSummary(base({ events: [ev(-5, "replied", { ref: "g1" })] }));
    expect(goneQuiet([quiet], NOW)).toHaveLength(1);
    expect(goneQuiet([{ ...quiet, shootOn: DAY }], NOW)).toHaveLength(0);
  });
});

describe("a free call's time", () => {
  const call = ev(-2, "call", { ref: "c1" });
  it.each<[string, Partial<Lead>]>([
    ["the call", { when: iso(2), events: [...asked, call, deposit] }],
    ["the call, moved", { when: iso(3), events: [...asked, call, deposit, ev(-1, "reschedule", { ref: `c1:${iso(3)}` })] }],
  ])("is not a shoot date: %s", async (_, o) => {
    await put(o);
    expect(await patch({ stage: "Confirmed" })).toEqual({ error: "Confirmed needs a shoot date.", status: 409 });
  });
  it("does not hide a session booked before it", async () => {
    await put({ when: iso(2), events: [...asked, ev(-3, "booking", { ref: "b1" }), call, deposit] });
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
  });
});

describe("after a contract is sent", () => {
  it.each(["mail", "link"] as const)("by %s, the page has the lead as it now stands, so its next change goes through", async (send) => {
    await put({ quoteYes: iso(-1), shootOn: DAY, events: [...asked, deposit] });
    const before = (await readLead(kv as never, s, id))!;
    const c = draft(null, id, { to: { name: "Maya", email: EMAIL }, text: "Agreed." }, iso(0));
    if ("error" in c) throw new Error(c.error);
    await writeContract(kv as never, s, c);
    const res = await PATCH(
      new Request("https://juliangigola.com/api/contract", { method: "PATCH", headers: { "cf-access-jwt-assertion": KEY }, body: JSON.stringify({ id: c.id, to: c.to, text: c.text, send }) }),
    );
    const { lead } = (await res.json()) as { lead: Lead };
    expect(lead).toMatchObject({ contract: "Sent" });
    // The old version is still refused: the check itself is as it was.
    expect(await patch({ stage: "Confirmed", rev: before.rev })).toMatchObject({ status: 409 });
    expect(await patch({ stage: "Confirmed", rev: lead.rev })).toMatchObject({ stage: "Confirmed" });
  });
});
