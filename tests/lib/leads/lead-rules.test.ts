import { beforeEach, describe, expect, it, vi } from "vitest";
import { patchLead } from "../../../lib/leads/lead-patch";
import { sealer } from "@/lib/seal";
import { appendLog } from "@/lib/leads/activity-log";
import { merge } from "../../../lib/leads/lead-crm";
import { readLead, recordLead, writeLead } from "../../../lib/leads/lead-store";
import { applyLeadEvent, quoteOk, type Lead, type LeadEvent } from "../../../lib/leads/leads";
import { FakeKV, LEADS_KEY } from "../../backend/fakes";

/* The desk's rules on a hand change (lib/flags/leadrules.ts): what a move to Confirmed needs, and the yes to a quote. Fake people only. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));

const s = (await sealer(LEADS_KEY))!;
const EMAIL = "maya@example.test";
const AT = "2026-12-01T10:00:00.000Z";
const WHEN = "2099-01-10T18:00:00.000Z";
const BOTH = "Confirmed needs a shoot date and a paid deposit.";
const DATE = "Confirmed needs a shoot date.";
const PAID = "Confirmed needs a paid deposit.";
const pay = (amount: number, kind: LeadEvent["kind"] = "payment"): LeadEvent => ({ at: AT, kind, amount, ref: `${kind}:${amount}` });
const bill = (o: object) => ({ no: "1226", at: AT, date: "2026-12-01", lines: [{ desc: "Portraits", qty: 1, rate: 650 }], paid: 0, ...o });

let kv: FakeKV;
let id: string;
const put = async (o: Partial<Lead>) => {
  await writeLead(kv as never, s, id, {
    email: EMAIL,
    name: "Maya Ortiz",
    stage: "Quoted",
    stageAt: AT,
    firstAt: AT,
    lastAt: AT,
    unread: false,
    events: [],
    ...o,
  });
  kv.puts = [];
};
const patch = async (body: Record<string, unknown>) => {
  const r = await patchLead(kv as never, s, { id, ...body });
  return "error" in r ? r : r.lead;
};
const stored = async () => (await readLead(kv as never, s, id))!;

beforeEach(async () => {
  flag.on = true;
  kv = new FakeKV();
  id = await s.id(EMAIL);
});

describe("a hand move to Confirmed", () => {
  it.each<[string, Partial<Lead>, string]>([
    ["nothing", {}, BOTH],
    ["a deposit only", { events: [pay(200)] }, DATE],
    ["a date and a Stripe link, no payment", { when: WHEN, deposit: "https://dashboard.stripe.com/payments/pi_1" }, PAID],
    ["a deposit typed on an invoice, no payment", { when: WHEN, invoices: [bill({ paid: 100 })] as never }, PAID],
    ["a date only", { when: WHEN }, PAID],
    ["a payment given back", { when: WHEN, events: [pay(200), pay(200, "refund")] }, PAID],
    ["an unpaid invoice", { when: WHEN, invoices: [bill({})] as never }, PAID],
    ["a collab with no date", { deal: "collab" }, DATE],
    ["a Lost lead", { stage: "Lost" }, BOTH],
  ])("is refused with %s, and writes nothing", async (_, o, error) => {
    await put(o);
    expect(await patch({ stage: "Confirmed" })).toEqual({ error, status: 409 });
    expect(kv.puts).toEqual([]);
  });

  it("asks nothing more of a booked lead once its session day has passed", async () => {
    const past = { when: "2026-12-05T18:00:00.000Z", events: [{ at: AT, kind: "booking" as const, ref: "b1" }] };
    await put({ ...past, stage: "Confirmed" });
    expect(await patch({ stage: "Confirmed", notes: "Bring the coat" })).toMatchObject({ stage: "Confirmed", notes: "Bring the coat" });
    await put({ ...past, stage: "Shot" });
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
  });

  it.each<[string, Partial<Lead>]>([
    ["a gift that paid it whole", { paidInFull: "gift" }],
    ["a payment on the log", { events: [pay(200)] }],
    ["an invoice marked paid", { invoices: [bill({ paidAt: AT })] as never }],
    ["a payment on an invoice", { invoices: [bill({ payments: [{ at: AT, amount: 50, how: "Zelle", ref: "hand:1" }] })] as never }],
    ["a collab, no money", { deal: "collab" }],
  ])("goes through with a date and %s", async (_, o) => {
    await put({ when: WHEN, ...o });
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
  });

  it("counts a payment that has rolled off the lead's last 50 events, less its refund", async () => {
    await put({ when: WHEN });
    await appendLog(kv as never, s, id, { email: EMAIL, name: "Maya" }, [pay(200)]);
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
    await put({ when: WHEN, events: [pay(200, "refund")] });
    expect(await patch({ stage: "Confirmed" })).toEqual({ error: PAID, status: 409 });
  });

  it("counts a payment in the same patch", async () => {
    await put({ when: WHEN });
    const payment = { amount: 200, date: "2026-12-02", method: "Zelle" };
    expect(await patch({ stage: "Confirmed", payment })).toMatchObject({ stage: "Confirmed" });
  });

  it("lets a later stage come back, and every other move through", async () => {
    await put({ stage: "Shot" });
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
    await put({});
    expect(await patch({ stage: "Shot" })).toMatchObject({ stage: "Shot" });
  });

  it("leaves the site's own booking alone, and everything with the flag off", async () => {
    await put({});
    await recordLead({ INBOX: kv as never, LEADS_KEY }, EMAIL, { event: { at: AT, kind: "booking", ref: "b1" } });
    expect((await stored()).stage).toBe("Confirmed");
    flag.on = false;
    await put({});
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
  });
});

describe("only this job's date and money count", () => {
  const on = (day: string, kind: LeadEvent["kind"], o: Partial<LeadEvent> = {}): LeadEvent => ({ at: `2026-${day}T18:00:00.000Z`, kind, ...o });
  const paid = (day: string, amount = 200, ref = "pi_1", note = "Deposit") => on(day, "payment", { amount, ref, note });
  const back = (day: string, amount: number, ref = "refund-pi_1") => on(day, "refund", { amount, ref });
  /** Asked, shot and delivered in the summer, on a $200 deposit. */
  const summer = [on("06-01", "inquiry", { ref: "m1" }), on("06-02", "booking", { ref: "b1" }), paid("06-02"), on("06-20", "stage", { note: "Delivered" })];
  const again = [...summer, on("12-01", "inquiry", { ref: "m2" }), on("12-02", "stage", { note: "Quoted" })];
  const JUNE = "2026-06-10T18:00:00.000Z";

  it.each<[string, Partial<Lead>, LeadEvent[], string]>([
    ["a deposit refunded in full", { when: WHEN }, [on("12-01", "inquiry"), paid("12-02"), back("12-03", 200)], PAID],
    ["part of it refunded after a cancel", { when: WHEN }, [on("12-01", "inquiry"), paid("12-02"), on("12-03", "cancel", { ref: "cancel:b1" }), back("12-03", 100, "refund-pi_1-10000")], PAID],
    ["a deposit kept from a cancelled session", { when: WHEN }, [on("12-01", "inquiry"), paid("12-02"), on("12-03", "cancel", { ref: "cancel:b1" })], PAID],
    ["a returning client's last date and deposit", { when: JUNE, deposit: "https://dashboard.stripe.com/payments/pi_1" }, again, BOTH],
    ["a returning client's last deposit and a new date", { when: WHEN }, again, PAID],
    ["one who said no the first time", { when: WHEN }, [on("06-01", "inquiry"), paid("06-02"), on("06-03", "outcome", { note: "lost" }), on("12-01", "inquiry", { ref: "m2" })], PAID],
    ["a gift bought for someone", { when: WHEN }, [on("12-01", "inquiry"), paid("12-02", 650, "pi_g", "Gift session")], PAID],
    ["a hand payment undone", { when: WHEN }, [paid("12-02", 200, "hand:1", "Zelle"), paid("12-03", -200, "undo:hand:1", "Undone: Zelle")], PAID],
    ["a returning client he moved back himself", { when: WHEN }, [...summer, on("12-02", "stage", { note: "Quoted" })], PAID],
    ["a lost lead he moved back himself", { when: WHEN }, [on("06-01", "inquiry"), paid("06-02"), on("06-03", "outcome", { note: "lost" }), on("12-02", "stage", { note: "Replied" })], PAID],
    ["one from the old Lost", { when: WHEN }, [on("06-01", "inquiry"), paid("06-02"), on("06-03", "stage", { note: "Lost" }), on("12-02", "stage", { note: "Quoted" })], PAID],
    ["a site session already past", { when: "2026-12-05T18:00:00.000Z" }, [on("12-01", "inquiry"), on("12-01", "booking", { ref: "b1" }), paid("12-02")], DATE],
    ["last job's invoice", { when: WHEN, invoices: [bill({ paidAt: "2026-06-21T18:00:00.000Z" })] as never }, again, PAID],
  ])("refuses %s", async (_, o, log, error) => {
    await put(o);
    await appendLog(kv as never, s, id, { email: EMAIL, name: "Maya" }, log);
    expect(await patch({ stage: "Confirmed" })).toEqual({ error, status: 409 });
  });

  it.each<[string, Partial<Lead>, LeadEvent[]]>([
    ["a paid deposit", {}, [on("12-01", "inquiry"), paid("12-02")]],
    ["a first payment a moment before its inquiry", {}, [{ ...paid("12-01"), at: "2026-12-01T17:59:58.000Z" }, on("12-01", "inquiry")]],
    ["a returning client's payment just before the new inquiry", {}, [...summer, { ...paid("12-01", 200, "pi_2"), at: "2026-12-01T17:59:58.000Z" }, on("12-01", "inquiry", { ref: "m2" })]],
    ["part of the deposit refunded, no cancel", {}, [on("12-01", "inquiry"), paid("12-02"), back("12-03", 50, "refund-pi_1-5000")]],
    ["a new deposit after a cancel, the old one refunded late", {}, [on("12-01", "inquiry"), paid("12-02"), on("12-03", "cancel", { ref: "cancel:b1" }), paid("12-04", 200, "pi_2"), back("12-05", 200)]],
    ["a step back from Confirmed", {}, [on("12-01", "inquiry"), on("12-02", "booking", { ref: "b1" }), paid("12-02"), on("12-04", "stage", { note: "Quoted" })]],
    ["a step back from Shot", {}, [on("12-01", "inquiry"), paid("12-02"), on("12-03", "stage", { note: "Shot" }), on("12-05", "stage", { note: "Quoted" })]],
    ["a message mid-job, then a step back", {}, [on("12-01", "inquiry"), paid("12-02"), on("12-03", "stage", { note: "Selecting" }), on("12-05", "inquiry", { ref: "m2" }), on("12-06", "stage", { note: "Quoted" })]],
    ["a lead reopened where it stopped", {}, [on("12-01", "inquiry"), paid("12-02"), on("12-03", "outcome", { note: "lost" }), on("12-05", "outcome", { note: "" })]],
    ["a cancelled call, which is no job", {}, [on("12-01", "inquiry"), on("12-01", "call", { ref: "c1" }), paid("12-02"), on("12-03", "cancel", { ref: "cancel:c1" })]],
    ["a second message while the first is open", {}, [on("12-01", "inquiry", { ref: "m1" }), on("12-02", "replied"), paid("12-03"), on("12-05", "inquiry", { ref: "m2" })]],
    ["a hand payment dated the day of the cancel", {}, [paid("12-02"), on("12-03", "cancel", { ref: "cancel:b1" }), { ...paid("12-03", 200, "hand:2", "Zelle"), at: "2026-12-03T12:00:00.000Z" }]],
    ["last job's invoice opened again since", {}, [...summer, on("06-21", "invoice-paid", { note: "0626 paid, $450.00", amount: 450 }), on("12-01", "inquiry", { ref: "m2" }), paid("12-02", 200, "pi_2"), on("12-03", "invoice-paid", { note: "0626 unpaid again", amount: -450 })]],
  ])("lets %s through", async (_, o, log) => {
    await put({ when: WHEN, ...o });
    await appendLog(kv as never, s, id, { email: EMAIL, name: "Maya" }, log);
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
  });

  it("counts a deposit that lands with its booking", async () => {
    await put({ stage: "Inquiry", events: [on("12-01", "inquiry", { ref: "m1" })] });
    await recordLead({ INBOX: kv as never, LEADS_KEY }, EMAIL, [
      { event: on("12-02", "booking", { ref: "b1" }), when: WHEN },
      { event: paid("12-02") },
    ]);
    await patch({ stage: "Quoted" });
    expect(await patch({ stage: "Confirmed" })).toMatchObject({ stage: "Confirmed" });
  });
});

describe("a yes to the quote", () => {
  it("is set once and taken back, each with a line on the timeline", async () => {
    await put({ quote: 650 });
    const yes = (await patch({ quoteYes: true })) as Lead;
    expect(yes.quoteYes).toBeTruthy();
    expect(((await patch({ quoteYes: true })) as Lead).events).toHaveLength(1);
    const no = (await patch({ quoteYes: false })) as Lead;
    expect(no).not.toHaveProperty("quoteYes");
    expect(no.events.map((e) => [e.kind, e.note])).toEqual([
      ["quote-yes", "yes"],
      ["quote-yes", "undone"],
    ]);
    expect(await patch({ quoteYes: "maybe" })).toMatchObject({ status: 400 });
  });

  it("goes with a new price, not with the same one", async () => {
    await put({ quote: 650, quoteYes: AT });
    expect(await patch({ quote: 650 })).toHaveProperty("quoteYes", AT);
    expect(await patch({ quote: 700 })).not.toHaveProperty("quoteYes");
    await put({ quote: 650, quoteYes: AT });
    expect(await patch({ quote: null })).not.toHaveProperty("quoteYes");
  });

  it("goes with a new quote doc", async () => {
    await put({ quoteYes: AT });
    const quoteDoc = {
      date: "2026-12-02",
      lines: [{ desc: "Portraits", qty: 1, rate: 650 }],
      b: { due: "2026-12-16", photo: `invoice-photo:${"a".repeat(32)}`, crop: { x: 0.5, y: 0.5, z: 1 }, to: { name: "Maya" } },
    };
    const l = (await patch({ quoteDoc })) as Lead;
    expect(l.quotes).toHaveLength(1);
    expect(l).not.toHaveProperty("quoteYes");
  });

  it("does not carry to a past client's next inquiry, nor from a merged record's own quote", () => {
    const base = { email: EMAIL, name: "Maya", stageAt: AT, firstAt: AT, lastAt: AT, unread: false, events: [] };
    const back = applyLeadEvent({ ...base, stage: "Delivered", quoteYes: AT }, EMAIL, { event: { at: AT, kind: "inquiry", ref: "m2" } });
    expect(back.stage).toBe("Inquiry");
    expect(back).not.toHaveProperty("quoteYes");
    const other: Lead = { ...base, email: "m2@example.test", stage: "Quoted", quote: 500, quoteYes: AT };
    expect(merge({ ...base, stage: "Quoted", quote: 900 }, other, AT)).not.toHaveProperty("quoteYes");
    expect(merge({ ...base, stage: "Quoted" }, other, AT)).toMatchObject({ quote: 500, quoteYes: AT });
  });

  it("is ignored with the flag off, and a stored one is still read", async () => {
    flag.on = false;
    await put({ quoteYes: AT });
    expect(await patch({ quoteYes: false })).toHaveProperty("quoteYes", AT);
    expect(quoteOk(await stored())).toBe(true);
  });
});
