import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH, POST } from "@/app/api/contract/route";
import type { ContractRow } from "@/lib/contracts/contract";
import { sameWords } from "@/lib/contracts/fields";
import { putOwn } from "@/lib/leads/own-store";
import { SITE_RATES, usd } from "@/lib/leads/rates";
import { readLog } from "@/lib/leads/activity-log";
import { readLead, writeLead } from "@/lib/leads/lead-store";
import { ANSWERS_SEP } from "@/lib/booking/call-questions";
import { termsOf } from "@/lib/proofs/terms";
import type { Lead } from "@/lib/leads/leads";
import { sealer } from "@/lib/seal";
import { FakeEmail, FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";

/* A contract takes its numbers from Rates, a client's own terms first (/api/contract). Private figures are made up. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const LEAD = "b".repeat(32);
let kv: FakeKV;
const seal = async () => (await sealer(LEADS_KEY))!;
/** After the terms changed (`BY_HAND_BEFORE`): a client from before gets the old ones. */
const T = "2026-12-31T20:00:00.000Z";
const rate = (id: string) => SITE_RATES.find((r) => r.id === id)!;
const put = async (o: Partial<Lead>) =>
  writeLead(kv as never, await seal(), LEAD, { email: "ana@example.com", name: "Ana Vale", stage: "Confirmed", stageAt: T, firstAt: T, lastAt: T, unread: false, events: [], ...o }, null);
const call = async (method: "POST" | "PATCH", body: unknown) => {
  const r = await (method === "POST" ? POST : PATCH)(new Request("https://juliangigola.com/api/contract", { method, headers: { "cf-access-jwt-assertion": KEY }, body: JSON.stringify(body) }));
  return { status: r.status, ...((await r.json()) as { row: ContractRow; error?: string }) };
};
const make = (o = {}) => call("POST", { lead: LEAD, ...o });

beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY, CLIENT_EMAIL: new FakeEmail(), EMAIL: new FakeEmail(), PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) } };
});

describe("a new contract", () => {
  it("takes the numbers of their session's rate", async () => {
    await put({ kind: "headshots" });
    const { row } = await make();
    const r = rate("headshots");
    expect(row.filled).toMatchObject({ rate: "headshots", fee: r.price, deposit: r.deposit, photos: r.photos, length: r.length, back: r.back });
    expect(row.text).toContain(usd(r.price!));
  });

  it("keeps what they booked over what the rate says today", async () => {
    await put({ kind: "portraits", quote: 650, events: [{ at: T, kind: "booking", ref: "b1", note: "Portraits | 30 more minutes, a third look, Photos in 48 hours", total: 650, photos: 12 }] });
    const { row } = await make();
    expect(row.filled).toMatchObject({ fee: 650, terms: "booked", back: "48 hours", due: "After the shoot" });
    expect(row.filled!.photos).toMatch(/^12 /);
    expect(row.filled!.length).not.toBe(rate("portraits").length);
  });

  it("a digitals visit with editorial portraits has the length, photos and deposit of both", async () => {
    await put({
      kind: "digitals",
      quote: 700,
      deposit: "https://dashboard.stripe.com/payments/pi_1",
      events: [
        { at: T, kind: "payment", ref: "pi_1", note: "Deposit", amount: 350 },
        { at: T, kind: "booking", ref: "b1", note: `Studio digitals${ANSWERS_SEP}editorial portraits in the same visit`, total: 700, photos: 5 },
      ],
    });
    const { row } = await make();
    expect(row.filled).toMatchObject({
      name: "Studio digitals and editorial portraits",
      fee: 700,
      deposit: 350,
      length: "105 minutes",
      photos: "5 retouched photos, and the digitals unretouched",
      terms: "booked",
    });
    expect(row.filled!.back).toContain("1 week");
  });

  it("gives an earlier Portraits booking its 20 photos, and a cancelled booking no terms", async () => {
    const booking = { at: T, kind: "booking" as const, ref: "b1", note: "Portraits" };
    await put({ kind: "portraits", quote: 500, events: [booking] });
    expect((await make()).row.filled!.photos).toMatch(/^20 /);
    await put({ kind: "portraits", quote: 500, events: [booking, { at: T, kind: "cancel", ref: "cancel:b1" }] });
    expect((await make()).row.filled).toMatchObject({ terms: "quoted", photos: rate("portraits").photos });
  });

  describe("states the photos their gallery includes", () => {
    const EARLY = "2026-11-20T20:00:00.000Z";
    const NAME: Record<string, string> = { headshots: "Headshots", "model-test": "Model test", graduation: "Graduation photos", portraits: "Portraits" };
    const count = (row: ContractRow) => Number(row.filled!.photos!.match(/^\d+/)![0]);
    /** Alone in the store: the log keeps every event an earlier case wrote. */
    const fresh = (o: Partial<Lead>) => (kv.data.clear(), put(o));
    const gallery = async () => {
      const s = await seal();
      return termsOf((await readLead(kv as never, s, LEAD))!, await readLog(kv as never, s, LEAD)).included;
    };
    it.each(Object.keys(NAME))("%s: booked on the site before, by hand before, and booked since", async (kind) => {
      const booking = { at: EARLY, kind: "booking" as const, ref: "b1", note: NAME[kind] };
      const old = kind === "portraits" ? 20 : 10;
      await fresh({ kind, quote: 350, stageAt: EARLY, firstAt: EARLY, events: [booking] });
      const site = (await make()).row;
      expect([count(site), await gallery(), site.filled!.terms]).toEqual([old, old, "booked"]);
      expect(site.filled!.photos).not.toMatch(/or more/);

      await fresh({ kind, quote: 350, stageAt: EARLY, firstAt: EARLY });
      const hand = (await make()).row;
      expect([count(hand), await gallery(), hand.filled!.fee, hand.filled!.terms]).toEqual([old, old, 350, "booked"]);

      const now = count({ filled: { photos: rate(kind).photos } } as ContractRow);
      await fresh({ kind, events: [{ ...booking, at: T, total: rate(kind).price!, photos: now }] });
      const since = (await make()).row;
      expect([count(since), await gallery(), since.filled!.photos]).toEqual([now, now, rate(kind).photos]);
    });

    it.each(Object.keys(NAME))("%s: a new client booked by hand gets a gallery with at least the contract's photos", async (kind) => {
      await fresh({ kind, quote: 500 });
      expect(await gallery()).toBe({ portraits: 20, graduation: 25 }[kind] ?? 10);
      expect(await gallery()).toBeGreaterThanOrEqual(count((await make()).row));
    });

    it("an earlier client back for a Graduation by hand gets that job's count, and one with only the earlier job keeps theirs", async () => {
      const first = [{ at: EARLY, kind: "booking" as const, ref: "b1", note: "Graduation photos" }, { at: "2026-12-05T20:00:00.000Z", kind: "stage" as const, note: "Delivered" }];
      await fresh({ kind: "graduation", quote: 500, firstAt: EARLY, events: [...first, { at: T, kind: "inquiry" }] });
      expect([count((await make()).row), await gallery()]).toEqual([25, 25]);
      await fresh({ kind: "graduation", stage: "Delivered", stageAt: "2026-12-05T20:00:00.000Z", firstAt: EARLY, events: first });
      const s = await seal();
      expect(termsOf((await readLead(kv as never, s, LEAD))!, await readLog(kv as never, s, LEAD))).toEqual({ included: 10, price: 15 });
    });

    it("reads a kind he typed by hand, and leaves an earlier client's price to him when none was quoted", async () => {
      await fresh({ kind: "Portrait session", stageAt: EARLY, firstAt: EARLY });
      const { row } = await make();
      expect([row.filled!.rate, count(row), row.filled!.fee]).toEqual(["portraits", 20, undefined]);
    });

    it("finds a booking only the whole log still has", async () => {
      await fresh({ kind: "headshots", quote: 350 });
      const s = await seal();
      await kv.put(`log:${LEAD}`, await s.seal([{ at: EARLY, kind: "booking", ref: "b1", note: "Headshots" }]));
      expect([count((await make()).row), await gallery()]).toEqual([10, 10]);
    });

    it("gives a later job its own count", async () => {
      const first = [{ at: EARLY, kind: "booking" as const, ref: "b1", note: "Portraits" }, { at: "2026-12-05T20:00:00.000Z", kind: "stage" as const, note: "Delivered" }];
      await fresh({ kind: "portraits", firstAt: EARLY, deposit: "https://dashboard.stripe.com/payments/pi_OLD", events: [...first, { at: T, kind: "inquiry" }, { at: T, kind: "booking", ref: "b2", note: "Portraits", total: 600, photos: 15 }] });
      expect(count((await make()).row)).toBe(15);
      await fresh({ kind: "portraits", quote: 900, firstAt: EARLY, deposit: "https://dashboard.stripe.com/payments/pi_OLD", events: [...first, { at: T, kind: "inquiry" }] });
      expect((await make()).row.filled).toMatchObject({ photos: rate("portraits").photos, terms: "quoted" });
    });
  });

  it("puts the price he quoted before the rate's, and takes a private rate by its id", async () => {
    await putOwn(kv as never, await seal(), "rate", { id: "half1", at: T, name: "Half day", price: 1111, deposit: 300 } as never);
    await put({ kind: "brand" });
    expect((await make({ rate: "half1" })).row.filled).toMatchObject({ name: "Half day", fee: 1111, deposit: 300 });
    await put({ kind: "brand", quote: 900 });
    expect((await make({ rate: "half1" })).row.filled).toMatchObject({ fee: 900, terms: "quoted" });
  });

  it("does not take terms from another session, or from a job that is over", async () => {
    const booking = { at: "2026-10-01T12:00:00.000Z", kind: "booking" as const, ref: "b1", note: "Headshots", total: 400, photos: 3 };
    await put({ kind: "portraits", events: [booking] });
    const other = (await make()).row.filled!;
    expect([other.photos, other.terms]).toEqual([rate("portraits").photos, undefined]);
    const again = [{ ...booking, note: "Portraits", photos: 20 }, { at: "2026-10-20T12:00:00.000Z", kind: "stage" as const, note: "Delivered" }, { at: "2026-12-20T12:00:00.000Z", kind: "inquiry" as const }];
    await put({ kind: "portraits", quote: 900, events: again });
    expect((await make()).row.filled).toMatchObject({ fee: 900, terms: "quoted", photos: rate("portraits").photos });
  });

  it("leaves the price to him when the quote and the booking differ, and for a gift", async () => {
    const booking = { at: T, kind: "booking" as const, ref: "b1", note: "Portraits", total: 750, photos: 15 };
    await put({ kind: "portraits", quote: 500, events: [booking] });
    expect((await make()).row.filled!.fee).toBeUndefined();
    await put({ kind: "portraits", events: [booking] });
    expect((await make()).row.filled!.fee).toBe(750);
    await put({ kind: "portraits", paidInFull: "gift", events: [{ ...booking, total: undefined }] });
    const { row } = await make();
    expect([row.filled!.fee, row.filled!.deposit]).toEqual([undefined, undefined]);
    expect(row.text).toMatch(/to be set/);
  });

  it("knows a graduation booking by its own title", async () => {
    await put({ kind: "graduation", quote: 400, events: [{ at: T, kind: "booking", ref: "b1", note: "Graduation photos", total: 400, photos: 25 }] });
    expect((await make()).row.filled!.terms).toBe("booked");
  });

  it("refuses a rate that is gone and, when asked for a fresh one, to write over a draft", async () => {
    await put({ kind: "headshots" });
    expect((await make({ rate: "nope1" })).status).toBe(404);
    // An add-on is not a session.
    expect((await make({ rate: "rush" })).status).toBe(404);
    const { row } = await make({ fresh: true });
    expect((await make({ fresh: true })).status).toBe(409);
    const { contracts } = (await (await GET(new Request("https://juliangigola.com/api/contract?all", { headers: { "cf-access-jwt-assertion": KEY } }))).json()) as { contracts: ContractRow[] };
    expect(contracts).toEqual([row]);
  });
});

describe("a draft's lines", () => {
  it("change one by one, and the text with them; null clears one", async () => {
    await put({ kind: "headshots" });
    const { row } = await make();
    const a = await call("PATCH", { id: row.id, fields: { location: "Pier 7, Oakland", due: "After the shoot" } });
    expect(a.row.text).toContain("Pier 7, Oakland");
    expect(a.row.filled).toMatchObject({ fee: rate("headshots").price, due: "After the shoot" });
    const b = await call("PATCH", { id: row.id, fields: { location: null } });
    expect(b.row.text).not.toContain("Pier 7");
    expect(b.row.filled!.location).toBeUndefined();
    expect((await call("PATCH", { id: row.id, fields: { fee: 1.5 } })).status).toBe(400);
  });

  it("keep their values through a send, and a deposit over the price does not go out", async () => {
    await put({ kind: "headshots", quote: 150 });
    const { row } = await make();
    const lines = { date: "June 1, 2027", location: "Oakland", due: "After the shoot", usage: "Personal use" };
    const over = await call("PATCH", { id: row.id, fields: lines });
    const to = { name: "Ana Vale", email: "ana@example.com" };
    const no = await call("PATCH", { id: row.id, to, text: over.row.text, send: "link" });
    expect([no.status, no.error]).toEqual([400, expect.stringMatching(/deposit is more/)]);
    const ok = await call("PATCH", { id: row.id, fields: { deposit: 50 } });
    expect((await call("PATCH", { id: row.id, to, text: ok.row.text, send: "link" })).status).toBe(200);
    const { contracts } = (await (await GET(new Request("https://juliangigola.com/api/contract?all", { headers: { "cf-access-jwt-assertion": KEY } }))).json()) as { contracts: ContractRow[] };
    expect(contracts[0].sentAt).toBeTruthy();
    expect(sameWords(contracts[0])).toBe(true);
  });

  it("cannot change once it is out, or once its words were edited by hand", async () => {
    await put({ kind: "headshots" });
    const { row } = await make();
    const to = { name: "Ana Vale", email: "ana@example.com" };
    const text = row.text.replace(/to be set/gi, "agreed");
    expect((await call("PATCH", { id: row.id, to, text })).status).toBe(200);
    expect((await call("PATCH", { id: row.id, fields: { location: "Oakland" } })).status).toBe(409);
    await call("PATCH", { id: row.id, to, text, send: "link" });
    const out = await call("PATCH", { id: row.id, fields: { location: "Oakland" } });
    expect([out.status, out.error]).toEqual([409, expect.stringMatching(/with the client/)]);
  });
});
