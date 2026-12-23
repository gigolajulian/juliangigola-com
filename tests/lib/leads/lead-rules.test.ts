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
const WHEN = "2027-01-10T18:00:00.000Z";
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
    ["a deposit only", { deposit: "https://dashboard.stripe.com/payments/pi_1" }, DATE],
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

  it.each<[string, Partial<Lead>]>([
    ["the site's deposit", { deposit: "https://dashboard.stripe.com/payments/pi_1" }],
    ["a gift that paid it whole", { paidInFull: "gift" }],
    ["a payment on the log", { events: [pay(200)] }],
    ["an invoice marked paid", { invoices: [bill({ paidAt: AT })] as never }],
    ["a deposit on an invoice", { invoices: [bill({ paid: 100 })] as never }],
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
