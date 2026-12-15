import { beforeEach, describe, expect, it, vi } from "vitest";
// Relative imports: the coverage scanner resolves `@/` under src/, which this repo does not have.
import { cleanPatch, cleanPayment, patchLead } from "../../../lib/leads/lead-patch";
import { sealer } from "@/lib/seal";
import { readLead, writeLead } from "../../../lib/leads/lead-store";
import { applyLeadEvent, type Lead } from "../../../lib/leads/leads";
import { FakeKV, LEADS_KEY } from "../../backend/fakes";

/* patchLead called directly: what each field does to the stored lead, what
   it refuses, and that a refused patch writes nothing. Fake people only. */

const s = (await sealer(LEADS_KEY))!;
const EMAIL = "maya@example.com";
let kv: FakeKV;
let id: string;

beforeEach(async () => {
  kv = new FakeKV();
  id = await s.id(EMAIL);
  const lead: Lead = applyLeadEvent(null, EMAIL, {
    event: { at: "2026-11-01T10:00:00Z", kind: "inquiry", ref: "msg:1" },
    name: "Maya Ortiz",
  });
  await writeLead(kv as never, s, id, lead);
  kv.puts = [];
});

const patch = async (body: Record<string, unknown>): Promise<{ status: number; body: { lead?: Lead; error?: string } }> => {
  const r = await patchLead(kv as never, s, { id, ...body });
  return "error" in r ? { status: r.status, body: { error: r.error } } : { status: 200, body: { lead: r.lead } };
};
const stored = async () => (await readLead(kv as never, s, id))!;
const BILL = { date: "2026-11-06", lines: [{ desc: "Portraits", qty: 1, rate: 450 }], paid: 100 };

describe("patchLead: refusals", () => {
  it.each([
    [{ contract: "Maybe" }, 400, "Unknown status."],
    [{ release: "Lost" }, 400, "Unknown status."],
    [{ stage: "Booked" }, 400, "Unknown stage."],
    [{ snoozeUntil: "later" }, 400, "Bad time."],
    [{ remind: { at: "never" } }, 400, "Bad time."],
    [{ quote: -1 }, 400, "Bad amount."],
    [{ quote: 1e7 }, 400, "Bad amount."],
    [{ licence: { use: "Web", end: "2027-13-40" } }, 400, "Bad date."],
    [{ invoice: { date: "2026-11-06", lines: [] } }, 400, "One to"],
    [{ invoicePaid: { no: "0999", paid: true } }, 404, "No such invoice."],
    [{ mergeFrom: "nobody" }, 404, "Gone."],
  ])("%j answers %i and writes nothing", async (body, status, error) => {
    const r = await patch(body);
    expect(r.status).toBe(status);
    expect(r.body.error).toContain(error);
    expect(kv.puts).toEqual([]);
  });

  it("404s a lead that is not there", async () => {
    const res = await patchLead(kv as never, s, { id: "0000", seen: true });
    expect(res).toEqual({ error: "Gone.", status: 404 });
  });

  it("answers 500 for a lead that will not open, and a merge from one, writing nothing", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const other = await s.id("other@example.com");
    kv.data.set(`lead:${other}`, { value: "not a sealed lead" } as never);
    kv.puts = [];
    expect(await patchLead(kv as never, s, { id: other, seen: true })).toEqual({
      error: "That lead cannot be opened. LEADS_KEY may have changed.",
      status: 500,
    });
    expect((await patch({ mergeFrom: other })).status).toBe(500);
    expect(kv.puts).toEqual([]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe("patchLead: fields", () => {
  it("stage and snooze land on the timeline, and an empty snooze wakes it", async () => {
    expect((await patch({ stage: "Quoted", snoozeUntil: "2026-12-01T00:00:00Z" })).status).toBe(200);
    let l = await stored();
    expect(l.stage).toBe("Quoted");
    expect(l.snoozeUntil).toBe("2026-12-01T00:00:00Z");
    expect(l.events.slice(-2).map((e) => [e.kind, e.note])).toEqual([
      ["stage", "Quoted"],
      ["snooze", "2026-12-01T00:00:00Z"],
    ]);
    await patch({ snoozeUntil: "" });
    l = await stored();
    expect(l.snoozeUntil).toBeUndefined();
    expect(l.events.at(-1)).toMatchObject({ kind: "snooze", note: "woken" });
  });

  it("seen false marks it unread again; seen true opens it", async () => {
    await patch({ seen: false });
    expect((await stored()).unread).toBe(true);
    await patch({ seen: true });
    expect((await stored()).unread).toBe(false);
  });

  it("cleans the details: trimmed, @ on the handle, kind lowercased, a blank name kept", async () => {
    const { body } = await patch({
      details: { name: "  ", phone: " 408 555 0100 ", ig: "maya.shoots", company: "", kind: "  Portraits " },
    });
    expect(body.lead).toMatchObject({ name: "Maya Ortiz", phone: "408 555 0100", ig: "@maya.shoots", kind: "portraits" });
    expect(body.lead?.company).toBeUndefined();
    expect(body.lead?.events.at(-1)?.kind).toBe("edit");
  });

  it("sets and clears a quote, logging each", async () => {
    await patch({ quote: 1200 });
    expect((await stored()).quote).toBe(1200);
    await patch({ quote: null });
    const l = await stored();
    expect(l.quote).toBeUndefined();
    expect(l.events.filter((e) => e.kind === "quote").map((e) => e.note)).toEqual(["1200", ""]);
  });

  it("sets a reminder with its text cut to size, and clears it", async () => {
    await patch({ remind: { at: "2026-11-20T17:00:00-08:00", text: "x".repeat(60) } });
    let l = await stored();
    expect(l.remind).toEqual({ at: "2026-11-21T01:00:00.000Z", text: "x".repeat(28) });
    await patch({ remind: null });
    l = await stored();
    expect(l.remind).toBeUndefined();
    expect(l.events.at(-1)).toMatchObject({ kind: "remind", note: "" });
  });

  it("keeps paper status, notes, lost reason and a licence", async () => {
    await patch({
      contract: "Signed",
      release: "Sent",
      notes: "  call after 6  ",
      lostReason: "budget",
      licence: { use: "Web, 1 year", end: "2027-11-06" },
    });
    expect(await stored()).toMatchObject({
      contract: "Signed",
      release: "Sent",
      notes: "call after 6",
      lostReason: "budget",
      licence: { use: "Web, 1 year", end: "2027-11-06" },
    });
    await patch({ notes: "   " });
    expect((await stored()).notes).toBeUndefined();
  });

  it("keeps a delivery due day and edits owed, refuses a bad one, and clears it", async () => {
    await patch({ deliver: { due: "2026-12-12", count: 40 } });
    expect((await stored()).deliver).toEqual({ due: "2026-12-12", count: 40 });
    for (const bad of [{ due: "12/12" }, { count: 2.5 }, { count: -1 }]) expect((await patch({ deliver: bad })).status).toBe(400);
    expect((await stored()).deliver).toEqual({ due: "2026-12-12", count: 40 });
    await patch({ deliver: null });
    expect((await stored()).deliver).toBeUndefined();
  });

  it("sets a site deposit's Stripe link, and refuses anything that is not one", async () => {
    const link = "https://dashboard.stripe.com/payments/pi_3Ui4YN2Bylws4J9O";
    for (const bad of ["https://evil.example/pi_1", "https://dashboard.stripe.com/payments/ch_123456789", 5])
      expect((await patch({ deposit: bad })).status).toBe(400);
    expect((await stored()).deposit).toBeUndefined();
    await patch({ deposit: link });
    expect((await stored()).deposit).toBe(link);
  });

  it("refuses a stale tab with 409, so a payment the webhook wrote since is never written over", async () => {
    const read = await stored();
    // The Stripe webhook records a payment after the desk read the lead.
    const paid = applyLeadEvent(read, EMAIL, { event: { at: "2026-11-02T10:00:00Z", kind: "payment", ref: "pi_1", amount: 200 } });
    await writeLead(kv as never, s, id, paid, read);
    kv.puts = [];
    const stale = await patch({ notes: "old tab", rev: read.rev });
    expect(stale.status).toBe(409);
    expect(kv.puts).toEqual([]);
    expect((await stored()).events.some((e) => e.ref === "pi_1")).toBe(true);
    // With the rev it now holds, the same edit goes through and answers the next rev.
    const fresh = await patch({ notes: "new tab", rev: (await stored()).rev });
    expect(fresh.status).toBe(200);
    expect(fresh.body.lead?.rev).toBe((await stored()).rev);
    expect((await stored()).notes).toBe("new tab");
  });

  it("makes no outside call for a stage or contract change", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await patch({ stage: "Confirmed", contract: "Sent" });
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("patchLead: invoices marked by hand", () => {
  it("a new invoice takes the month's number and bumps the count", async () => {
    const { body } = await patch({ invoice: BILL });
    expect(body.lead?.invoices?.[0]).toMatchObject({ no: "1126", paid: 100 });
    expect(kv.data.get("invoices:1126")?.value).toBe("1");
  });

  it("paid adds the balance once, a second tap changes nothing, unpaid takes off what was added", async () => {
    await patch({ invoice: BILL });
    await patch({ invoicePaid: { no: "1126", paid: true } });
    let l = await stored();
    expect(l.invoices?.[0].paidAt).toBeTruthy();
    const paidEvents = () => l.events.filter((e) => e.kind === "invoice-paid");
    expect(paidEvents().map((e) => [e.note, e.amount])).toEqual([["1126 paid, $350.00", 350]]);
    await patch({ invoicePaid: { no: "1126", paid: true } });
    l = await stored();
    expect(paidEvents()).toHaveLength(1);
    await patch({ invoicePaid: { no: "1126", paid: false } });
    l = await stored();
    expect(l.invoices?.[0]).toMatchObject({ unpaid: true });
    expect(l.invoices?.[0].paidAt).toBeUndefined();
    expect(paidEvents().map((e) => [e.note, e.amount])).toEqual([
      ["1126 paid, $350.00", 350],
      ["1126 unpaid again", -350],
    ]);
  });

  it("can mark paid the invoice made in the same patch", async () => {
    const { status, body } = await patch({ invoice: BILL, invoicePaid: { no: "1126", paid: true } });
    expect(status).toBe(200);
    expect(body.lead?.invoices?.[0].paidAt).toBeTruthy();
  });
});

describe("a hand payment's time", () => {
  // QA, 2026-12-04: a payment logged today read noon UTC (4 AM Pacific), so it sorted below "Added by hand" an hour earlier.
  it("is the time it was logged when it was paid today (Pacific), noon UTC for an earlier day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T03:30:00Z")); // Dec 4, 7:30 PM Pacific: already Dec 5 in UTC
    try {
      const today = cleanPayment({ amount: 300, date: "2026-12-04", method: "Zelle" });
      expect(today).toMatchObject({ at: "2026-12-05T03:30:00.000Z" });
      const earlier = cleanPayment({ amount: 300, date: "2026-12-01", method: "Zelle" });
      expect(earlier).toMatchObject({ at: "2026-12-01T12:00:00.000Z" });
    } finally {
      vi.useRealTimers();
    }
  });
});
describe("cleanPatch", () => {
  it("refuses fields that only claim their type", () => {
    expect(cleanPatch({ snoozeUntil: 123 })).toEqual({ error: "Bad time.", status: 400 });
    expect(cleanPatch({ stage: "Nope" })).toEqual({ error: "Unknown stage.", status: 400 });
    expect(cleanPatch({ contract: "Maybe" })).toEqual({ error: "Unknown status.", status: 400 });
    expect(cleanPatch({ quoteToInvoice: 5 })).toEqual({ error: "No such quote.", status: 404 });
  });

  it("passes a well formed patch through, waking a snooze with an empty string", () => {
    expect(cleanPatch({ stage: "Quoted", contract: "Sent", snoozeUntil: "" })).toEqual({ stage: "Quoted", contract: "Sent" });
  });
});

describe("patchLead: Done and its Undo (the phone's swipe)", () => {
  const DONE = () => ({ snoozeUntil: new Date(Date.parse("2026-12-02T10:00:00Z") + 30 * 86_400_000).toISOString() });
  const state = (l: Lead) => ({ unread: l.unread, snoozeUntil: l.snoozeUntil, lastAt: l.lastAt, stage: l.stage, stageAt: l.stageAt });

  it.each([true, false])("Undo restores the lead exactly, read or unread (was unread: %s)", async (wasUnread) => {
    await patch({ seen: !wasUnread });
    const before = state(await stored());
    expect(before.unread).toBe(wasUnread);
    await patch(DONE());
    expect((await stored()).snoozeUntil).toBeTruthy();
    // what the Undo button sends: clear the snooze, then put the read state back
    await patch({ snoozeUntil: "", seen: !wasUnread });
    expect(state(await stored())).toEqual(before);
  });

  it("clearing a snooze alone still flags the lead unread (the lead page's Unsnooze)", async () => {
    await patch({ seen: true });
    await patch(DONE());
    await patch({ snoozeUntil: "" });
    expect((await stored()).unread).toBe(true);
  });
});

