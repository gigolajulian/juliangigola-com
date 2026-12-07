import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordLead } from "@/lib/leads/lead-store";
import { sealer } from "@/lib/seal";
import { applyLeadEvent, type Lead } from "@/lib/leads/leads";
import { paidOn } from "@/lib/leads/invoice";
import { newEvents, paidTotal, readLog, readMaster } from "@/lib/leads/activity-log";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { desk } from "../desk-routes";
import { byCodeUnit } from "@/lib/utils";

/* The activity log (`lib/leads/activity-log.ts`): every event in full, per
   client and in one master list, sealed, and cleaned up with the lead. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
});
const s = async () => (await sealer(LEADS_KEY))!;
const env = () => ({ INBOX: kv as never, LEADS_KEY });
const t = (m: number) => new Date(Date.UTC(2026, 10, 1, 10, m)).toISOString();

describe("applyLeadEvent, money", () => {
  // Made after the cut-off (PAID_BEFORE), so only a payment settles them.
  const inv = (no: string, rate: number) => ({
    no,
    date: "2026-12-01",
    lines: [{ desc: "Session", qty: 1, rate }],
    paid: 0,
    at: "2026-12-01T10:00:00Z",
  });
  const withInvoices = (...invoices: ReturnType<typeof inv>[]): Lead => ({
    ...applyLeadEvent(null, "a@example.com", { event: { at: t(0), kind: "inquiry" } }),
    invoices,
  });

  it("settles the one invoice a non-deposit payment matches, and never on a deposit", () => {
    const l = withInvoices(inv("1126", 1700), inv("1126-2", 400));
    const deposit = applyLeadEvent(l, l.email, { event: { at: t(1), kind: "payment", ref: "pi_1", note: "Deposit", amount: 1700 } });
    expect(deposit.invoices!.every((v) => !v.paidAt)).toBe(true);
    const paid = applyLeadEvent(l, l.email, { event: { at: t(2), kind: "payment", ref: "pi_2", amount: 1700 }, settles: true });
    expect(paid.invoices!.map((v) => !!paidOn(v))).toEqual([true, false]);
  });

  it("leaves two invoices of the same balance alone unless the payment names one", () => {
    const l = withInvoices(inv("1126", 500), inv("1126-2", 500));
    expect(
      applyLeadEvent(l, l.email, { event: { at: t(2), kind: "payment", ref: "pi_3", amount: 500 }, settles: true }).invoices!.some(
        (v) => v.paidAt,
      ),
    ).toBe(false);
    const named = applyLeadEvent(l, l.email, {
      event: { at: t(2), kind: "payment", ref: "pi_4", amount: 500 },
      settles: true,
      invoiceNo: "1126-2",
    });
    expect(named.invoices!.map((v) => !!paidOn(v))).toEqual([false, true]);
  });

  it("a cancel clears the booked time", () => {
    const l = applyLeadEvent(null, "a@example.com", { event: { at: t(0), kind: "booking", ref: "b1" }, when: t(600) });
    expect(applyLeadEvent(l, l.email, { event: { at: t(1), kind: "cancel", ref: "cancel:b1" } }).when).toBeUndefined();
  });
});

describe("the log", () => {
  it("keeps every event past the lead's 50, per client and in the master, sealed", async () => {
    for (let i = 0; i < 60; i++) await recordLead(env(), "a@example.com", { event: { at: t(i), kind: "wrote", ref: `g${i}` } });
    await recordLead(env(), "b@example.com", { event: { at: t(30), kind: "inquiry", ref: "msg:b" }, name: "Bo" });
    const seal = await s();
    const id = await seal.id("a@example.com");
    const log = await readLog(kv as never, seal, id);
    expect(log).toHaveLength(60);
    const master = await readMaster(kv as never, seal);
    expect(master).toHaveLength(61);
    expect(master.map((m) => m.event.at)).toEqual([...master.map((m) => m.event.at)].sort(byCodeUnit));
    // Linked both ways: the client entry names its master key, the master entry the lead.
    expect(kv.data.has(log[0].m)).toBe(true);
    expect(master.find((m) => m.email === "b@example.com")?.lead).toBe(await seal.id("b@example.com"));
    expect(JSON.stringify([...kv.data.entries()].filter(([k]) => k.startsWith("log")))).not.toContain("example.com");
  });

  it("logs what he does on the desk once, and a merged record's history is not logged twice", async () => {
    await recordLead(env(), "a@example.com", { event: { at: t(0), kind: "inquiry", ref: "msg:a" }, name: "Ana" });
    await recordLead(env(), "a2@example.com", { event: { at: t(1), kind: "inquiry", ref: "msg:a2" }, name: "Ana" });
    const seal = await s();
    const [a, a2] = [await seal.id("a@example.com"), await seal.id("a2@example.com")];
    await desk("PATCH", "", { body: JSON.stringify({ id: a, stage: "Quoted", quote: 1200 }) });
    await desk("PATCH", "", { body: JSON.stringify({ id: a, mergeFrom: a2 }) });
    const log = await readLog(kv as never, seal, a);
    expect(log.map((e) => e.kind)).toEqual(["inquiry", "inquiry", "stage", "quote", "merge"]);
    expect(kv.data.has(`log:${a2}`)).toBe(false);
    const master = await readMaster(kv as never, seal);
    expect(master).toHaveLength(5);
    expect(master.every((m) => m.lead === a)).toBe(true);
  });

  it("Mark paid settles an invoice by hand and lands on the log", async () => {
    await recordLead(env(), "a@example.com", { event: { at: t(0), kind: "inquiry", ref: "msg:a" }, name: "Ana" });
    const seal = await s();
    const id = await seal.id("a@example.com");
    const made = await (
      await desk("PATCH", "", {
        body: JSON.stringify({ id, invoice: { date: "2026-11-02", lines: [{ desc: "Session", qty: 1, rate: 900 }], paid: 100 } }),
      })
    ).json();
    const no = made.lead.invoices[0].no;
    const paid = await (await desk("PATCH", "", { body: JSON.stringify({ id, invoicePaid: { no, paid: true } }) })).json();
    expect(paid.lead.invoices[0].paidAt).toBeTruthy();
    expect((await readLog(kv as never, seal, id)).at(-1)).toMatchObject({ kind: "invoice-paid", amount: 800 });
    // Cash counts as money in the export; unmarking takes it off again.
    const paidCol = async () => {
      const [h, r] = (await (await desk("GET", "/csv")).text()).trim().split("\r\n");
      return r.split(",")[h.split(",").indexOf("paid total")];
    };
    expect(await paidCol()).toBe("800");
    // A double tap counts once.
    await desk("PATCH", "", { body: JSON.stringify({ id, invoicePaid: { no, paid: true } }) });
    expect(await paidCol()).toBe("800");
    await desk("PATCH", "", { body: JSON.stringify({ id, invoicePaid: { no, paid: false } }) });
    expect(await paidCol()).toBe("0");
    await desk("PATCH", "", { body: JSON.stringify({ id, invoicePaid: { no, paid: false } }) });
    expect(await paidCol()).toBe("0");
  });

  it("emptying the trash deletes the log and its master entries too", async () => {
    await recordLead(env(), "gone@example.com", { event: { at: t(0), kind: "inquiry", ref: "msg:g" } });
    const seal = await s();
    const id = await seal.id("gone@example.com");
    await desk("PATCH", "", { body: JSON.stringify({ id, trash: true }) });
    await desk("DELETE");
    expect([...kv.data.keys()].filter((k) => k.startsWith("log"))).toEqual([]);
  });

  it("logs a payment with no desk invoice on top of a Stripe deposit, and an undo takes it off again", async () => {
    await recordLead(env(), "a@example.com", { event: { at: t(0), kind: "inquiry", ref: "msg:a" }, name: "Ana" });
    await recordLead(env(), "a@example.com", { event: { at: t(1), kind: "payment", ref: "pi_1", note: "Deposit", amount: 100 } });
    const seal = await s();
    const id = await seal.id("a@example.com");
    const paid = async () => paidTotal(await readLog(kv as never, seal, id));
    const res = await desk("PATCH", "", {
      body: JSON.stringify({ id, payment: { amount: 1500, date: "2026-11-16", method: "Zelle", ref: "11262" } }),
    });
    const lead = (await res.json()).lead as Lead;
    const logged = lead.events.at(-1)!;
    expect(logged).toMatchObject({ kind: "payment", amount: 1500, note: "Zelle, 11262", at: "2026-11-16T12:00:00.000Z" });
    expect(await paid()).toBe(1600);
    await desk("PATCH", "", { body: JSON.stringify({ id, payment: { undo: logged.ref } }) });
    expect(await paid()).toBe(100);
    // Undone once is undone: a second tap finds nothing standing to undo.
    expect((await desk("PATCH", "", { body: JSON.stringify({ id, payment: { undo: logged.ref } }) })).status).toBe(404);
    expect(await paid()).toBe(100);
  });

  it("logs a payment on an Instagram lead and refuses a bad one", async () => {
    await recordLead(env(), "ig:@ana.k", { event: { at: t(0), kind: "inquiry", ref: "dm:1" }, name: "Ana K" });
    const seal = await s();
    const id = await seal.id("ig:@ana.k");
    for (const bad of [
      { amount: 0 },
      { amount: 50, date: "2099-01-01", method: "Cash" },
      { amount: 50, date: "2026-11-12", method: "Gold" },
    ])
      expect((await desk("PATCH", "", { body: JSON.stringify({ id, payment: bad }) })).status).toBe(400);
    const r = await desk("PATCH", "", { body: JSON.stringify({ id, payment: { amount: 150, date: "2026-11-12", method: "Venmo" } }) });
    expect((await r.json()).lead.events.at(-1)).toMatchObject({ kind: "payment", amount: 150, note: "Venmo" });
    expect(paidTotal(await readLog(kv as never, seal, id))).toBe(150);
  });

  it("exports both CSVs: clients with paid and open balance, every event", async () => {
    await recordLead(env(), "a@example.com", { event: { at: t(0), kind: "inquiry", ref: "msg:a" }, name: "Ana" });
    await recordLead(env(), "a@example.com", { event: { at: t(1), kind: "payment", ref: "pi_1", note: "Deposit", amount: 100 } });
    const clients = await (await desk("GET", "/csv")).text();
    const [head, row] = clients.trim().split("\r\n");
    const cols = head.split(",");
    expect(row.split(",")[cols.indexOf("paid total")]).toBe("100");
    expect(cols).toContain("open balance");
    const events = (await (await desk("GET", "/csv?events")).text()).trim().split("\r\n");
    expect(events[0]).toBe("time,client,email,kind,detail,amount,lead id");
    expect(events).toHaveLength(3);
    expect(events[2]).toContain("payment");
  });
});

describe("old invoices", () => {
  it("count as paid before the cut-off unless marked unpaid; newer ones wait for a payment", async () => {
    const { isSettled, PAID_BEFORE } = await import("@/lib/leads/invoice");
    expect(isSettled({ at: "2026-10-01T00:00:00Z" })).toBe(true);
    expect(isSettled({ at: "2026-10-01T00:00:00Z", unpaid: true })).toBe(false);
    expect(isSettled({ at: `${PAID_BEFORE}T10:00:00Z` })).toBe(false);
    expect(isSettled({ at: `${PAID_BEFORE}T10:00:00Z`, paidAt: "x" })).toBe(true);
  });
});

describe("newEvents", () => {
  it("returns only the events the earlier copy did not have", () => {
    const a = { at: t(0), kind: "inquiry" as const };
    const b = { at: t(1), kind: "stage" as const, note: "Quoted" };
    expect(newEvents([a], [a, b])).toEqual([b]);
    expect(newEvents(undefined, [a])).toEqual([a]);
  });
});
