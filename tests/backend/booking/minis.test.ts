import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, FakeStore, fakeLock, reply } from "../fakes";
import { forgetToken } from "@/lib/google";
import { MINIS, miniTotal, type Mini } from "@/lib/booking/minis";
import { EVENTS, refundShare, registerMini } from "@/lib/booking/rules";
import { amountOf } from "@/lib/booking/deposit";
import { confirmMail, sendCancelled } from "@/lib/booking/confirm";
import { depositFor, takesDeposit } from "@/lib/leads/deposit-terms";
import { parseBooking } from "@/lib/booking/engine";
import { BookingLock } from "@/worker/booking-lock";

/* A mini session (`lib/booking/minis.ts`): its own slug in the engine, slots on its one day (a Monday, closed in my week) at
   20-minute steps, paid in full through the deposit route, counted in /api/minis. Fixture only: the real list ships empty. */

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-11T20:00:00Z")); // a Wednesday, noon in San Jose

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { POST: deposit } = await import("@/app/api/deposit/route");
const { GET: slots } = await import("@/app/api/slots/route");
const { GET: minis } = await import("@/app/api/minis/route");

const MINI: Mini = {
  slug: "test-minis-2026",
  title: "Test minis",
  day: "2026-11-23",
  first: 600,
  last: 680,
  length: 20,
  price: 150,
  look: "20 minutes on red gel seamless, five retouched frames.",
  place: "Studio in San Jose.",
};
const OAUTH = JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "c" });
const ZONE = "America/Los_Angeles";
// Monday 2026-11-23, 10:00 Pacific.
const TEN = "2026-11-23T18:00:00.000Z";
const BODY = {
  slug: MINI.slug,
  start: TEN,
  timeZone: ZONE,
  name: "QA One",
  email: "one@example.com",
  hold: "11111111-1111-4111-8111-111111111111",
};
const post = (body: unknown) =>
  deposit(new Request("https://juliangigola.com/api/deposit", { method: "POST", body: JSON.stringify(body) }));
const get = (q: string) => slots(new Request(`https://juliangigola.com/api/slots?${q}`));
const list = async () =>
  (await (await minis(new Request("https://juliangigola.com/api/minis?fresh"))).json()) as { minis: { left: number; total: number }[] };
const DAY = `slug=${MINI.slug}&start=2026-11-20&end=2026-11-26&timeZone=${ZONE}`;

let busy: { start: string; end: string }[];
let intents: URLSearchParams[];
beforeEach(() => {
  forgetToken();
  busy = [];
  intents = [];
  MINIS.push(MINI);
  registerMini(MINI);
  ctx.env = {
    INBOX: new FakeKV(),
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
    DOWNLOAD_LIMIT: { limit: async () => ({ success: true }) },
    STRIPE_SECRET_KEY: "sk_test_x",
    GCAL_OAUTH: OAUTH,
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: new FakeStore() }, { GCAL_OAUTH: OAUTH })),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return reply({ access_token: "t", expires_in: 3600 });
    if (url.includes("/freeBusy")) return reply({ calendars: { primary: { busy } } });
    if (url.includes("/calendars/primary/events")) return reply({ items: [] });
    if (url.endsWith("/payment_intents")) {
      intents.push(new URLSearchParams(String(init?.body)));
      return reply({ id: "pi_TEST10000000", client_secret: "s" });
    }
    return reply({}, 404);
  });
});
afterEach(() => {
  MINIS.length = 0;
  delete EVENTS[MINI.slug];
  vi.unstubAllGlobals();
});

describe("mini sessions", () => {
  it("offers 20-minute starts on its day only, though Monday is closed in my week", async () => {
    const o = await (await get(DAY)).json();
    expect(Object.keys(o.slots)).toEqual(["2026-11-23"]);
    expect(o.slots["2026-11-23"].map((s: string) => s.slice(11, 16))).toEqual(["10:00", "10:20", "10:40", "11:00", "11:20"]);
    expect(o).toMatchObject({ title: "Test minis", length: 20, where: false });
    expect(miniTotal(MINI)).toBe(5);
  });

  it("drops a start that touches a busy time and keeps its neighbours, with no padding", async () => {
    busy = [{ start: "2026-11-23T18:20:00Z", end: "2026-11-23T18:40:00Z" }]; // 10:20 to 10:40
    const o = await (await get(DAY)).json();
    expect(o.slots["2026-11-23"].map((s: string) => s.slice(11, 16))).toEqual(["10:00", "10:40", "11:00", "11:20"]);
    expect((await list()).minis[0]).toMatchObject({ left: 4, total: 5 });
  });

  it("counts a time held by a paying client as taken", async () => {
    expect((await list()).minis[0].left).toBe(5);
    expect((await post(BODY)).status).toBe(200);
    expect((await list()).minis[0]).toMatchObject({ left: 4, total: 5 });
    const second = await post({ ...BODY, email: "two@example.com", hold: "22222222-2222-4222-8222-222222222222" });
    expect(second.status).toBe(409);
  });

  it("charges the whole price, set from the slug", async () => {
    expect(amountOf(MINI.slug)).toBe(15000);
    expect(depositFor(MINI.slug)).toBe(150);
    expect(takesDeposit(MINI.slug)).toBe(true);
    const res = await post({ ...BODY, amount: 1 });
    expect((await res.json()).amount).toBe(15000);
    expect(intents[0].get("amount")).toBe("15000");
    expect(intents[0].get("description")).toContain("paid in full");
  });

  it("books at its own place: no address is asked or taken", () => {
    const p = parseBooking({ ...BODY, where: "somewhere else" });
    expect(p.ok && p.booking.where).toBe("Studio in San Jose.");
  });

  it("refuses a time off the 20-minute grid, another day, and an unknown or past mini", async () => {
    expect((await post({ ...BODY, start: "2026-11-23T18:10:00.000Z" })).status).toBe(409);
    expect((await post({ ...BODY, start: "2026-11-24T18:00:00.000Z" })).status).toBe(409);
    expect((await post({ ...BODY, slug: "no-such-minis" })).status).toBe(400);
    expect((await get(`slug=no-such-minis&start=2026-11-20&end=2026-11-26`)).status).toBe(400);
    expect(() => amountOf("no-such-minis")).toThrow();
    // Past its day: unlisted, and no starts left.
    vi.setSystemTime(new Date("2026-11-24T20:00:00Z"));
    expect((await list()).minis).toEqual([]);
    expect((await post(BODY)).status).toBe(400);
    vi.setSystemTime(new Date("2026-11-11T20:00:00Z"));
  });

  it("lists nothing, and reads no calendar, while the list is empty", async () => {
    MINIS.length = 0;
    vi.stubGlobal("fetch", () => Promise.reject(new Error("no calendar for an empty list")));
    expect(await (await minis(new Request("https://juliangigola.com/api/minis"))).json()).toEqual({ minis: [] });
  });

  it("says paid in full in the confirmation, with no balance", () => {
    const c = {
      name: "QA One",
      email: "one@example.com",
      session: MINI.title,
      start: TEN,
      end: "2026-11-23T18:20:00.000Z",
      uid: "abcdef1234567890",
      full: true,
      deposit: { ref: "pi_TEST10000000", at: "2026-11-11T20:00:00Z", amount: 150, fee: 10 },
      manage: null,
    };
    const { text } = confirmMail(c);
    expect(text).toContain("Paid in full: $150.00");
    expect(text).not.toContain("balance");
  });

  describe("the refund rule: all of it 7 days or more before, nothing after, no fee", () => {
    const at = (hours: number) => new Date(Date.now() + hours * 36e5).toISOString();
    const mini = (hours: number) => ({ start: at(hours), fee: 10, full: true });

    it("refunds 100% at 8 days and at exactly 7, and nothing at 6 days or one hour under 7", () => {
      expect(refundShare(mini(8 * 24))).toBe(1);
      expect(refundShare(mini(168))).toBe(1);
      expect(refundShare(mini(167))).toBe(0);
      expect(refundShare(mini(6 * 24))).toBe(0);
      expect(refundShare(mini(1))).toBe(0);
    });

    it("judges a moved mini by the earlier of its two times", () => {
      expect(refundShare({ ...mini(8 * 24), firstStart: at(6 * 24) })).toBe(0);
    });

    it("leaves a normal session at 90% and 70% exactly, and a full refund before the fee", () => {
      expect(refundShare({ start: at(8 * 24), fee: 10 })).toBe(0.9);
      expect(refundShare({ start: at(48), fee: 10 })).toBe(0.9);
      expect(refundShare({ start: at(47), fee: 10 })).toBe(0.7);
      expect(refundShare({ start: at(24), fee: 10 })).toBe(0.7);
      expect(refundShare({ start: at(23), fee: 10 })).toBe(0);
      expect(refundShare({ start: at(8 * 24) })).toBe(1);
      expect(refundShare({ start: at(6 * 24), fee: 10, full: false })).toBe(0.9);
    });
  });

  describe("the mails", () => {
    const c = {
      name: "QA One",
      email: "one@example.com",
      session: MINI.title,
      start: TEN,
      end: "2026-11-23T18:20:00.000Z",
      uid: "abcdef1234567890",
      full: true,
      deposit: { ref: "pi_TEST10000000", at: "2026-11-11T20:00:00Z", amount: 150, fee: 10 },
      manage: null,
    };
    const DEPOSIT_RULES = /deposit|balance|48 hours|90%|70%|booking fee/i;

    it("the confirmation states the mini's policy line and how to send someone", () => {
      const { text } = confirmMail(c);
      expect(text).toContain(
        "Refundable up to 7 days before. After that, move your time once or send someone in your place. To send someone in your place, reply to this email with their name.",
      );
      expect(text).not.toMatch(DEPOSIT_RULES);
    });

    it("the heads-up and the reminder say no refund now, never a 90% or 70% one", () => {
      const soon = confirmMail({ ...c, kind: "headsup" }).text;
      expect(soon).toContain("It is under 7 days now, so a cancellation keeps the payment. You can still move your time once");
      const remind = confirmMail({ ...c, kind: "reminder" }).text;
      expect(remind).toContain("It is under 24 hours now, so the session can no longer be moved and a cancellation keeps the payment.");
      for (const t of [soon, remind]) expect(t).not.toMatch(DEPOSIT_RULES);
      // Moved once already: no second move is offered.
      const moved = confirmMail({ ...c, kind: "headsup", moves: 1, firstStart: TEN }).text;
      expect(moved).toContain("The payment moved with the new time. A mini moves once, so this time stays.");
      expect(moved).not.toContain("move your time once");
    });

    it("the cancel mail: the whole payment back, or none under 7 days", async () => {
      const mailer = new FakeEmail();
      const gone = { name: "QA One", email: "one@example.com", session: MINI.title, start: TEN, full: true };
      await sendCancelled(mailer as never, gone, { refund: "refunded", usd: 150, back: 150 });
      await sendCancelled(mailer as never, gone, { refund: "kept", usd: 150, back: 0 });
      expect(String(mailer.sent[0].text)).toContain("Your $150 payment is refunded to your card.");
      expect(String(mailer.sent[1].text)).toContain(
        "It was under 7 days before the session as first booked, so the $150 payment is not refunded.",
      );
      for (const m of mailer.sent) expect(String(m.text)).not.toMatch(DEPOSIT_RULES);
    });

    it("leaves a normal session's mails word for word", async () => {
      const normal = { ...c, session: "Portraits", full: undefined, deposit: { ...c.deposit, amount: 250 } };
      expect(confirmMail(normal).text).toContain(
        "The balance is due after the shoot. Cancel 48 hours or more before for 90% back, or 24 hours or more before for 70% back. Under 24 hours it is not refunded. You can move it up to two times, until 24 hours before, and the deposit moves with it.",
      );
      expect(confirmMail({ ...normal, kind: "headsup" }).text).toContain(
        "you can cancel for 90% back. After that a cancellation returns 70%, and nothing in the last 24 hours.",
      );
      const mailer = new FakeEmail();
      await sendCancelled(mailer as never, { ...normal, full: undefined }, { refund: "kept", usd: 250, back: 0 });
      expect(String(mailer.sent[0].text)).toContain(
        "It was under 24 hours before the session as first booked, so the $250 deposit is not refunded.",
      );
    });
  });
});
