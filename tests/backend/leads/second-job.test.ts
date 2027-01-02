import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY } from "../fakes";
import { sealer, type Sealer } from "@/lib/seal";
import { openLead, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { patchLead } from "@/lib/leads/lead-patch";
import { newInvoice, newQuote } from "@/lib/leads/money-new";
import { depositOnQuote } from "@/lib/leads/paper";
import { fieldsOf } from "@/lib/leads/doc-send";
import { balance, depositOfLead, paidUpFront, type Quote } from "@/lib/leads/invoice";
import { merge } from "@/lib/leads/lead-crm";
import { setStage, undoLast } from "@/lib/leads/claude-acts";
import { DEPOSITS, PRICES } from "@/tests/prices";

/* A returning client: what was paid on the first job is that job's, never the next one's. Invented people only. */

const NOW = Date.parse("2027-01-02T20:00:00Z");
const EMAIL = "rowan@example.com";
const link = (ref: string) => `https://dashboard.stripe.com/payments/${ref}`;
const on = (day: string, kind: LeadEvent["kind"], more: Partial<LeadEvent> = {}): LeadEvent => ({ at: `2026-${day}T18:00:00.000Z`, kind, ...more });
/** What job 1 paid: no session's own deposit, so it is known wherever it turns up. */
const PAID = 137;
const b = { due: "2026-06-10", to: { name: "Rowan Vale", company: "", email: EMAIL }, project: "", caption: "", note: ["Thank you.", "", ""], depositNote: "", photo: `invoice-photo:${"0".repeat(32)}`, crop: { x: 0.5, y: 0.5, z: 1 }, tone: "dark" };
const line = { desc: "Portraits", sub: "15 retouched photos", qty: 1, rate: PRICES.portraits };
const Q1 = { no: "Q0626", at: "2026-06-03T18:00:00.000Z", date: "2026-06-03", lines: [line], paid: 0, deposit: PAID, sentAt: "2026-06-03T19:00:00.000Z", b } as unknown as Quote;
/** Job 1, delivered: its deposit paid at booking. */
const first = (more: Partial<Lead> = {}): Lead => ({
  email: EMAIL, name: "Rowan Vale", kind: "portraits", stage: "Delivered", stageAt: "2026-07-01T18:00:00.000Z", firstAt: "2026-06-01T18:00:00.000Z", lastAt: "2026-07-01T18:00:00.000Z", unread: false,
  deposit: link("pi_JobOne01"),
  events: [on("06-01", "inquiry", { ref: "m1" }), on("06-02", "payment", { ref: "pi_JobOne01", note: "Deposit", amount: PAID }), on("07-01", "stage", { note: "Delivered" })],
  ...more,
});
/** The same paid by one of his deposit links. */
const ask = { id: "a".repeat(16), at: "2026-06-01T20:00:00.000Z", until: "2026-07-01", amount: PAID, for: "Deposit to hold your date", covers: [], paidAt: "2026-06-02T18:00:00.000Z", got: PAID, ref: "pi_JobOne01" };
const byLink = (): Lead => first({ deposit: undefined, asks: [ask] as unknown as Lead["asks"] });

const again = (l: Lead) => applyLeadEvent(l, EMAIL, { event: on("12-20", "inquiry", { ref: "m2" }), kind: "headshots" });
const moved = (l: Lead) => applyLeadEvent(l, EMAIL, { event: on("12-20", "stage", { note: "Replied" }), stage: "Replied" });
/** As a build from before this rule stored it: the old deposit still on the lead, nothing marked. */
const stored = (l: Lead): Lead => {
  const { job, ...rest } = l as Lead & { job?: { was?: string } };
  return job?.was && !rest.deposit ? { ...rest, deposit: job.was } : rest;
};

let kv: FakeKV;
let s: Sealer;
let id: string;
const put = (l: Lead) => writeLead(kv as never, s, id, l, null);
/** A quote as the connector answers it. */
const quote = (r: object) => ok(r) as { quote: { no: string }; deposit?: number; again: boolean };
const read = async () => (await openLead(kv as never, s, id))!;
const c = () => ({ kv: kv as never, s, now: Date.now(), asset: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer });
/** The answer; fails the test when it was refused. */
const ok = <T extends object>(r: T): Exclude<T, { error: string }> => {
  if ("error" in r && r.error) throw new Error(String(r.error));
  return r as Exclude<T, { error: string }>;
};
const patch = async (body: object) => (ok(await patchLead(kv as never, s, { id, ...body })) as { lead: Lead }).lead;
beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  kv = new FakeKV();
  s = (await sealer(LEADS_KEY))!;
  id = await s.id(EMAIL);
});
afterEach(() => vi.useRealTimers());

describe("a second job on an old lead", () => {
  const openers: [string, Lead][] = [
    ["a new inquiry, a deposit at booking", again(first())],
    ["his own move back, a deposit at booking", moved(first())],
    ["a new inquiry, a deposit by link", again(byLink())],
    ["his own move back, a deposit by link", moved(byLink())],
  ];
  const all = openers.flatMap(([name, l]): [string, Lead][] => [[name, l], [`${name}, stored before this rule`, stored(l)]]);

  it.each(all)("quotes half of the new session, stored and printed: %s", async (_, l) => {
    await put(l);
    const made = quote(await newQuote(c(), id, { session: "headshots" }));
    expect(made).toMatchObject({ again: false, deposit: DEPOSITS.headshots });
    const lead = await read();
    const q = lead.quotes!.at(-1)!;
    expect([q.deposit, depositOnQuote(lead, q.lines, q), depositOfLead({ ...lead, quotes: [q] })]).toEqual(Array(3).fill(DEPOSITS.headshots));
  });

  it.each(all)("takes nothing off the new job's invoice: %s", async (_, l) => {
    await put(l);
    const q = quote(await newQuote(c(), id, { session: "headshots" })).quote;
    const lead = await read();
    expect([paidUpFront(lead), fieldsOf(lead, { kind: "invoice", from: lead.quotes!.at(-1) }).paid]).toEqual([0, "0"]);
    const inv = (await patch({ quoteToInvoice: q.no })).invoices!.at(-1)!;
    expect([inv.paid, balance(inv)]).toEqual([0, PRICES.headshots]);
  });

  it("leaves his own lines with no deposit set, as on a first job", async () => {
    await put(again(first()));
    quote(await newQuote(c(), id, { lines: [{ desc: "Wedding day", rate: 4200 }], fromJulian: true }));
    const lead = await read();
    const q = lead.quotes!.at(-1)!;
    expect([q.deposit, depositOnQuote(lead, q.lines, q)]).toEqual([0, 0]);
  });

  it.each(all)("never hands back the first job's quote for the same ask, then hands back the new one: %s", async (_, l) => {
    await put({ ...l, kind: "portraits", quotes: [{ ...Q1, sentAt: undefined }] });
    const made = quote(await newQuote(c(), id, { session: "portraits", note: undefined }));
    expect(made).toMatchObject({ again: false, deposit: DEPOSITS.portraits });
    expect(made.quote.no).not.toBe(Q1.no);
    expect(quote(await newQuote(c(), id, { session: "portraits" }))).toMatchObject({ again: true, quote: { no: made.quote.no } });
    const lead = await read();
    expect(lead.quotes).toHaveLength(2);
    // Job 1's stays as it was.
    expect(lead.quotes![0]).toMatchObject({ no: Q1.no, deposit: PAID });
    expect(lead.quotes![0].replacedBy).toBeUndefined();
  });

  it("the new job's own deposit comes off its invoice, once", async () => {
    await put(again(first()));
    await put(applyLeadEvent(await read(), EMAIL, { event: on("12-22", "payment", { ref: "pi_JobTwo02", note: "Deposit", amount: 200 }) }));
    await put(applyLeadEvent(await read(), EMAIL, { event: on("12-22", "booking", { ref: "bk2", deposit: 200 }), deposit: link("pi_JobTwo02") }));
    expect(paidUpFront(await read())).toBe(200);
    quote(await newQuote(c(), id, { session: "headshots" }));
    expect(ok(await newInvoice(c(), id, {}))).toMatchObject({ invoice: { depositOff: 200, left: PRICES.headshots - 200 } });
  });

  it("a deposit link he pastes on the new job stands for the new session's, not for what job 1 paid", async () => {
    await put(again(first({ quotes: [Q1] })));
    const lead = await patch({ deposit: link("pi_Pasted03") });
    expect(paidUpFront(lead)).toBe(DEPOSITS.headshots);
    expect(paidUpFront(await read())).toBe(DEPOSITS.headshots);
  });

  it.each([["booking", first({ quotes: [Q1] })], ["link", { ...byLink(), quotes: [Q1] }]] as [string, Lead][])("leaves job 1's papers alone, by %s: its quote says the same, and a late invoice takes its deposit off", async (_, l) => {
    const before = [depositOnQuote(l, Q1.lines, Q1), depositOfLead({ ...l, quotes: [Q1] })];
    for (const now of [again(l), stored(again(l))]) {
      await put(now);
      const lead = await read();
      expect([depositOnQuote(lead, Q1.lines, Q1), depositOfLead({ ...lead, quotes: [Q1] }, Q1.at)]).toEqual(before);
      expect(fieldsOf(lead, { kind: "invoice", from: Q1 }).paid).toBe(String(PAID));
      expect((await patch({ quoteToInvoice: Q1.no })).invoices!.at(-1)!.paid).toBe(PAID);
    }
  });

  it("never makes the new job's invoice out of job 1's open quote", async () => {
    await put(again(first({ quotes: [Q1] })));
    expect(await newInvoice(c(), id, {})).toMatchObject({ error: expect.stringMatching(/No quote on this lead/) });
    expect((await read()).invoices).toBeUndefined();
  });

  it("still knows the new job once its first line has dropped off the lead's own events", async () => {
    const busy = (l: Lead) => Array.from({ length: 60 }, (_, i) => i).reduce((a, i) => applyLeadEvent(a, EMAIL, { event: { at: new Date(Date.parse("2026-12-21T18:00:00Z") + i * 60e3).toISOString(), kind: "wrote", ref: `w${i}` } }), l);
    const l = again(first());
    await put(l); // the whole log has it
    for (const now of [busy(l), stored(busy(l))]) {
      await writeLead(kv as never, s, id, now, l);
      expect((await read()).events.some((e) => e.kind === "inquiry")).toBe(false);
      const q = quote(await newQuote(c(), id, { session: "headshots" }));
      expect(q.deposit).toBe(DEPOSITS.headshots);
      expect((await patch({ quoteToInvoice: q.quote.no })).invoices!.at(-1)!.paid).toBe(0);
    }
  });

  it("two records merged, the old client's into the new inquiry's: the old deposit stays with the old job", async () => {
    const other = { ...applyLeadEvent(null, "rowan.v@example.com", { event: on("12-20", "inquiry", { ref: "m2" }), name: "Rowan Vale" }) };
    const one = moved(merge(other, first(), "2026-12-21T18:00:00.000Z"));
    expect(paidUpFront(one)).toBe(0);
  });

  it("undoing Claude's move that opened the job gives the deposit back to it", async () => {
    await put(first());
    ok(await setStage(kv as never, s, id, "Replied"));
    expect(paidUpFront(await read())).toBe(0);
    ok(await undoLast(kv as never, s, id));
    expect([(await read()).deposit, paidUpFront(await read())]).toEqual([link("pi_JobOne01"), PAID]);
    await put(await read());
    expect(paidUpFront(await read())).toBe(PAID);
  });
});

describe("money that came in after the first job closed, before the next one opened", () => {
  const late = { ...ask, id: "b".repeat(16), at: "2026-12-18T18:00:00.000Z", paidAt: "2026-12-19T18:00:00.000Z", amount: 200, got: 200, ref: "pi_Link04" };
  const both: [string, (l: Lead) => Lead][] = [["as written now", (l) => l], ["stored before this rule", stored]];
  /** Booked and paid on the site while the lead stood at Delivered: no stage moves, no job opens. */
  const book = (l: Lead, when: string) =>
    applyLeadEvent(applyLeadEvent(l, EMAIL, { event: on("12-10", "payment", { ref: "pi_JobTwo02", note: "Deposit", amount: 200 }) }), EMAIL, { event: on("12-10", "booking", { ref: "bk2", deposit: 200 }), deposit: link("pi_JobTwo02"), when });

  it.each(both)("a link made and paid for the new shoot counts for it, %s", async (_, as) => {
    for (const open of [again, moved]) {
      await put(as(open(first({ asks: [late] as unknown as Lead["asks"] }))));
      const q = quote(await newQuote(c(), id, { session: "headshots" }));
      expect((await patch({ quoteToInvoice: q.quote.no })).invoices!.at(-1)!.paid).toBe(200);
    }
  });

  it.each(both)("a first job's link paid late is still the first job's, %s", async (_, as) => {
    await put(as(again(first({ deposit: undefined, asks: [{ ...ask, paidAt: "2026-12-22T18:00:00.000Z" }] as unknown as Lead["asks"] }))));
    expect([paidUpFront(await read()), paidUpFront(await read(), Q1.at)]).toEqual([0, PAID]);
  });

  it.each(both)("a session booked on the site keeps its deposit when they write later, shot already or with a call booked since, %s", async (_, as) => {
    const shot = again(book(first(), "2026-12-15T20:00:00Z"));
    const call = again(applyLeadEvent(book(first(), "2027-01-20T20:00:00Z"), EMAIL, { event: on("12-12", "call", { ref: "call1" }), when: "2026-12-14T20:00:00Z" }));
    for (const l of [shot, call]) {
      await put(as(l));
      expect([paidUpFront(await read()), paidUpFront(await read(), Q1.at)]).toEqual([200, PAID]);
    }
  });

  it("a booked session keeps its deposit when they write after its lines dropped off the lead's own events", async () => {
    const mails = Array.from({ length: 60 }, (_, i): LeadEvent => ({ at: new Date(Date.parse("2026-12-11T18:00:00Z") + i * 60e3).toISOString(), kind: "wrote", ref: `w${i}` }));
    await put(again(mails.reduce((l, event) => applyLeadEvent(l, EMAIL, { event }), book(first(), "2026-12-15T20:00:00Z"))));
    const lead = await read();
    expect([lead.deposit, lead.job?.was, lead.events.some((e) => e.kind === "booking")]).toEqual([link("pi_JobTwo02"), link("pi_JobOne01"), false]);
    expect(paidUpFront(lead)).toBeGreaterThan(0);
  });

  it.each(both)("a quote made before they wrote is the new job's, %s", async (_, as) => {
    const q2 = { ...Q1, no: "Q1226", at: "2026-12-11T18:00:00.000Z", lines: [{ desc: "Headshots", qty: 1, rate: PRICES.headshots }], deposit: 200 } as unknown as Quote;
    await put(as(again({ ...book(first(), "2027-01-20T20:00:00Z"), quotes: [q2] })));
    expect(quote(await newInvoice(c(), id, {}))).toMatchObject({ invoice: { depositOff: 200 } });
  });

  it.each(both)("a booking on a delivered lead leaves the first job's links behind, %s", async (_, as) => {
    await put(as(book(byLink(), "2027-01-20T20:00:00Z")));
    expect([paidUpFront(await read()), paidUpFront(await read(), Q1.at)]).toEqual([200, PAID]);
  });

  it("a merge keeps each job's deposit its own, whichever record takes the other", async () => {
    const other = (): Lead => applyLeadEvent(applyLeadEvent(applyLeadEvent(null, "rowan.v@example.com", { event: on("12-20", "inquiry", { ref: "m2" }), name: "Rowan Vale" }), "rowan.v@example.com", { event: on("12-21", "payment", { ref: "pi_JobTwo02", note: "Deposit", amount: 200 }) }), "rowan.v@example.com", { event: on("12-21", "booking", { ref: "bk2", deposit: 200 }), deposit: link("pi_JobTwo02"), when: "2027-01-20T20:00:00Z" });
    for (const m of [merge(first(), other(), "2026-12-22T18:00:00.000Z"), merge(other(), first(), "2026-12-22T18:00:00.000Z")])
      expect([paidUpFront(m), paidUpFront(m, Q1.at)]).toEqual([200, PAID]);
    // A stray record merged into a lead already on its second job.
    const stray: Lead = { ...first({ deposit: undefined, events: [on("12-23", "added")] }), email: "r@example.com", stage: "Inquiry" };
    const m = merge(again(first()), stray, "2026-12-24T18:00:00.000Z");
    expect([paidUpFront(m), paidUpFront(m, Q1.at)]).toEqual([0, PAID]);
  });
});

describe("a move Claude took back on a delivered lead", () => {
  it("changes nothing for the session booked before it, when they write later", async () => {
    await put(applyLeadEvent(applyLeadEvent(first(), EMAIL, { event: on("11-10", "payment", { ref: "pi_JobTwo02", note: "Deposit", amount: 200 }) }), EMAIL, { event: on("11-10", "booking", { ref: "bk2", deposit: 200 }), deposit: link("pi_JobTwo02"), when: "2026-11-20T20:00:00Z" }));
    vi.setSystemTime(Date.parse("2026-12-01T18:00:00Z"));
    ok(await setStage(kv as never, s, id, "Replied"));
    ok(await undoLast(kv as never, s, id));
    vi.setSystemTime(NOW);
    await put(again(await read()));
    expect([paidUpFront(await read()), paidUpFront(await read(), Q1.at)]).toEqual([200, PAID]);
  });
});

describe("the same job", () => {
  it("a quote asked for again on a lead that has paid comes back, and its deposit stays", async () => {
    await put(first({ stage: "Confirmed", events: first().events.slice(0, 2) }));
    const made = quote(await newQuote(c(), id, { session: "portraits" }));
    expect(made.deposit).toBe(PAID);
    expect(quote(await newQuote(c(), id, { session: "portraits" }))).toMatchObject({ again: true, quote: { no: made.quote.no }, deposit: PAID });
    expect((await read()).quotes).toHaveLength(1);
    expect(ok(await newInvoice(c(), id, {}))).toMatchObject({ invoice: { depositOff: PAID } });
  });

  it("a message while the job is on, or a step back from Shot, keeps the deposit", async () => {
    const on1 = first({ stage: "Shot", events: [...first().events.slice(0, 2), on("06-20", "stage", { note: "Shot" })] });
    for (const l of [again(on1), moved(on1)]) {
      await put(l);
      expect(paidUpFront(await read())).toBe(PAID);
    }
  });

  it("a session booked and paid for before the new inquiry, and still ahead, keeps its deposit", async () => {
    const booked = applyLeadEvent(
      applyLeadEvent(first(), EMAIL, { event: on("12-18", "payment", { ref: "pi_JobTwo02", note: "Deposit", amount: 200 }) }),
      EMAIL,
      { event: on("12-18", "booking", { ref: "bk2", deposit: 200 }), deposit: link("pi_JobTwo02"), when: "2027-01-20T20:00:00Z" },
    );
    for (const l of [again(booked), stored(again(booked))]) {
      await put(l);
      expect(paidUpFront(await read())).toBe(200);
    }
  });
});
