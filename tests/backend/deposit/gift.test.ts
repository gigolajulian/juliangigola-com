import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, FakeStore, fakeLock, LEADS_KEY, leadOf, reply, GOOGLE_OAUTH as OAUTH } from "../fakes";
import { forgetToken } from "@/lib/google";
import { BookingLock } from "@/worker/booking-lock";
import { giftSplit, isLiveKey, newCode, normCode, restoredCents, spentWhy } from "@/lib/booking/gift";
import { lockOp } from "@/lib/lock/client";
import { cancelBooking } from "@/lib/booking/deposit";
import { deskAction } from "@/lib/booking/changes";
import { recordBooking, type BookingRecord } from "@/lib/booking/engine";
import { applyLeadEvent } from "@/lib/leads/leads";
import { depositOfLead } from "@/lib/leads/invoice";
import { DEPOSITS, EXTRAS, PRICES } from "@/tests/prices";

// Pinned clock, as in api-deposit.test.ts.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-11T20:00:00Z"));

/* "Give a session" (`lib/booking/gift.ts`): the purchase intent, the webhook minting one code per purchase, the code
   read for the redeem field, and a deposit paid by a code with no card, once only. Test mode, off by default. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const { POST: buy } = await import("@/app/api/gift/route");
const { GET: check } = await import("@/app/api/gift/[code]/route");
const { POST: start } = await import("@/app/api/deposit/route");
const { POST: hook } = await import("@/app/api/stripe/route");

const WHSEC = "whsec_test";
const GIFT_PI = "pi_GIFT1234567890";
const wed = new Date(Date.now() + 7 * 864e5);
wed.setUTCDate(wed.getUTCDate() + ((3 - wed.getUTCDay() + 7) % 7));
const START = new Date(Date.UTC(wed.getUTCFullYear(), wed.getUTCMonth(), wed.getUTCDate(), 18)).toISOString();
const BODY = {
  slug: "portraits",
  start: START,
  timeZone: "America/Los_Angeles",
  name: "QA Test",
  email: "qa@example.com",
  phone: "+14085550100",
  where: "Studio",
};
const ASK = { buyerName: "Sam Buyer", buyerEmail: "sam@example.com", toName: "Ana", toEmail: "ana@example.com", note: "Happy birthday" };
/** What the buy form posts: the session and the kind, never an amount. */
const BUY = { ...ASK, sessionType: "portraits", kind: "deposit" };

type Call = { url: string; init?: RequestInit };
let calls: Call[];
let open: boolean;
let mails: { subject: string; text: string }[];
let clientMails: unknown[];

beforeEach(() => {
  forgetToken();
  calls = [];
  open = true;
  mails = [];
  clientMails = [];
  ctx.env = {
    INBOX: new FakeKV(),
    LEADS_KEY,
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
    STRIPE_SECRET_KEY: "sk_test_x",
    STRIPE_WEBHOOK_SECRET: WHSEC,
    GIFTS_ON: "1",
    EMAIL: { send: async (m: { subject: string; text: string }) => void mails.push(m) },
    CLIENT_EMAIL: { send: async (m: unknown) => void clientMails.push(m) },
    GCAL_OAUTH: OAUTH,
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: new FakeStore() }, { GCAL_OAUTH: OAUTH })),
    BOOKING_SECRET: "test-secret",
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("oauth2")) return reply({ access_token: "t", expires_in: 3600 });
    if (url.includes("/events?q=")) return reply({ items: [] });
    if (url.includes("/freeBusy"))
      return reply({
        calendars: { primary: { busy: open ? [] : [{ start: START, end: new Date(Date.parse(START) + 36e5).toISOString() }] } },
      });
    if (url.includes("/events")) return reply({ id: "ev1" });
    if (url.endsWith("/payment_intents")) return reply({ id: GIFT_PI, client_secret: `${GIFT_PI}_secret_x` });
    throw new Error(`unexpected fetch ${url}`);
  });
});

const stripeCalls = () => calls.filter((c) => c.url.includes("stripe"));
const json = (body: unknown) => new Request("https://juliangigola.com/api/gift", { method: "POST", body: JSON.stringify(body) });
const lock = () => ctx.env as Parameters<typeof lockOp>[0];

async function signed(body: string, at = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WHSEC), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${at}.${body}`));
  return `t=${at},v1=${[...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
/** Stripe's webhook for a paid gift: a portraits deposit gift unless `over` says otherwise. */
async function deliverGift(id = GIFT_PI, over: { sessionType?: string; giftKind?: string; cents?: number } = {}) {
  const { cents = 25000, ...tags } = over;
  const metadata = {
    kind: "gift",
    sessionType: "portraits",
    giftKind: "deposit",
    ...tags,
    buyerName: ASK.buyerName,
    buyerEmail: ASK.buyerEmail,
    toName: ASK.toName,
    toEmail: ASK.toEmail,
    note: ASK.note,
  };
  const body = JSON.stringify({
    type: "payment_intent.succeeded",
    data: { object: { id, amount: cents, amount_received: cents, currency: "usd", receipt_email: ASK.buyerEmail, metadata } },
  });
  return hook(
    new Request("https://juliangigola.com/api/stripe", { method: "POST", body, headers: { "stripe-signature": await signed(body) } }),
  );
}
/** A paid gift's code, through the webhook. */
async function mint(id = GIFT_PI, over: Parameters<typeof deliverGift>[1] = {}) {
  expect((await deliverGift(id, over)).status).toBe(200);
  const code = /JG-[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(mails.at(-1)!.text)![0];
  return code;
}
const redeem = (code: unknown, body: object = BODY) =>
  start(new Request("https://juliangigola.com/api/deposit", { method: "POST", body: JSON.stringify({ ...body, gift: code }) }));
/** What went out through CLIENT_EMAIL to one address (gift mails give `to` as a string, booking mails as { email }). */
const sentTo = (to: string) =>
  (clientMails as { to: string | { email: string }; subject: string; text: string }[]).filter(
    (m) => (typeof m.to === "string" ? m.to : m.to.email) === to,
  );
const insertedEvents = () => calls.filter((c) => c.init?.method === "POST" && /\/calendars\/primary\/events\?/.test(c.url)).length;

describe("the code", () => {
  it("is JG-XXXX-XXXX from a readable alphabet, and a typed one is cleaned up", () => {
    const c = newCode();
    expect(c).toMatch(/^JG-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(c).not.toMatch(/[01OIL]/);
    expect(normCode(` ${c.toLowerCase()} `)).toBe(c);
    expect(normCode("JG-0000-0000")).toBeNull();
    expect(normCode("nope")).toBeNull();
    expect(normCode(5)).toBeNull();
  });

  it("splits a deposit into what the gift covers and what is left for a card", () => {
    expect(giftSplit(25000, 25000)).toEqual({ covered: 25000, card: 0 });
    expect(giftSplit(10000, 25000)).toEqual({ covered: 10000, card: 0 });
    expect(giftSplit(30000, 25000)).toEqual({ covered: 25000, card: 5000 });
  });
});

describe("POST /api/gift", () => {
  it("makes the catalog's intent, whatever amount was sent, tagged as a gift for its session and kind", async () => {
    const res = await buy(json({ ...BUY, amount: 1, cents: 1 }));
    expect(await res.json()).toEqual({
      clientSecret: `${GIFT_PI}_secret_x`,
      intentId: GIFT_PI,
      amount: DEPOSITS.portraits * 100,
      currency: "usd",
      sessionType: "portraits",
      kind: "deposit",
    });
    const form = new URLSearchParams(String(stripeCalls()[0].init!.body));
    expect(form.get("amount")).toBe(String(DEPOSITS.portraits * 100));
    expect(form.get("metadata[kind]")).toBe("gift");
    expect(form.get("metadata[sessionType]")).toBe("portraits");
    expect(form.get("metadata[giftKind]")).toBe("deposit");
    expect(form.get("receipt_email")).toBe("sam@example.com");
    expect(form.get("metadata[toEmail]")).toBe("ana@example.com");
  });

  it("is off unless GIFTS_ON is 1", async () => {
    delete ctx.env.GIFTS_ON;
    expect((await buy(json(BUY))).status).toBe(503);
    expect(calls).toEqual([]);
  });

  it("runs on a live key with the flag on, and is off with it unset", async () => {
    ctx.env.STRIPE_SECRET_KEY = "sk_live_x";
    expect((await buy(json(BUY))).status).not.toBe(503);
    delete ctx.env.GIFTS_ON;
    expect((await buy(json(BUY))).status).toBe(503);
  });

  it("refuses a missing name and a bad email", async () => {
    expect((await buy(json({ ...BUY, buyerName: "" }))).status).toBe(400);
    expect((await buy(json({ ...BUY, buyerEmail: "nope" }))).status).toBe(400);
    expect((await buy(json({ ...BUY, toEmail: "nope" }))).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each(Object.keys(DEPOSITS) as (keyof typeof DEPOSITS)[])("prices %s at its deposit and at its full price", async (sessionType) => {
    const [deposit, full] = [DEPOSITS[sessionType] * 100, PRICES[sessionType] * 100];
    const one = async (kind: string) => {
      calls.length = 0;
      const res = await buy(json({ ...BUY, sessionType, kind, amount: 1 }));
      return { res, form: new URLSearchParams(String(stripeCalls()[0]?.init?.body ?? "")) };
    };
    const d = await one("deposit");
    expect((await d.res.json()).amount).toBe(deposit);
    expect(d.form.get("amount")).toBe(String(deposit));
    expect(d.form.get("metadata[sessionType]")).toBe(sessionType);
    const f = await one("full");
    expect((await f.res.json()).amount).toBe(full);
    expect(f.form.get("amount")).toBe(String(full));
    expect(f.form.get("metadata[giftKind]")).toBe("full");
  });

  it("refuses a wedding, a call, an unknown session and a bad kind, and asks Stripe for nothing", async () => {
    for (const sessionType of ["weddings", "wedding-call", "editorial", "nope", "", 5, undefined]) {
      expect((await buy(json({ ...BUY, sessionType }))).status, String(sessionType)).toBe(400);
    }
    for (const kind of ["half", "", 1, undefined]) expect((await buy(json({ ...BUY, kind }))).status, String(kind)).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("the webhook for a paid gift", () => {
  it("mints one code per purchase, tells hello@, and mails the recipient and the buyer's copy once", async () => {
    const code = await mint();
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe("Gift bought: $250 from Sam Buyer");
    expect(mails[0].text).toContain("Emailed to ana@example.com, and a copy to sam@example.com.");
    expect(mails[0].text).not.toContain("Not emailed");
    // The recipient gets the code; the buyer gets a copy of it. Nobody else is mailed.
    expect(clientMails).toHaveLength(2);
    expect(sentTo("ana@example.com")).toHaveLength(1);
    expect(sentTo("ana@example.com")[0].subject).toBe("Sam Buyer gave you a portrait session");
    expect(sentTo("ana@example.com")[0].text).toContain(`Gift code: ${code}`);
    expect(sentTo("sam@example.com")).toHaveLength(1);
    expect(sentTo("sam@example.com")[0].subject).toBe("Copy: your gift to Ana");
    expect(sentTo("sam@example.com")[0].text).toContain(`Gift code: ${code}`);
    for (const m of clientMails as { text: string }[]) expect(m.text).not.toMatch(/!|\u2014|\u2013/);
    // Stripe delivers twice: the same code, no second note, no second mail to anyone.
    expect((await deliverGift()).status).toBe(200);
    expect(mails).toHaveLength(1);
    expect(clientMails).toHaveLength(2);
    const { gift } = await lockOp(lock(), "giftRead", code);
    expect(gift).toMatchObject({
      code,
      cents: 25000,
      sessionType: "portraits",
      kind: "deposit",
      intent: GIFT_PI,
      buyer: { email: "sam@example.com" },
      to: { email: "ana@example.com" },
    });
    expect(Date.parse(gift!.expires) - Date.parse(gift!.at)).toBe(365 * 864e5);
    // The email is kept on the gift and is what was sent.
    expect(gift!.mail.to).toBe("ana@example.com");
    expect(gift!.mail.text).toContain(code);
    expect(gift!.mail.text).not.toMatch(/!|\u2014|\u2013/);
    expect(sentTo("ana@example.com")[0]).toMatchObject({ subject: gift!.mail.subject, text: gift!.mail.text });
    // A second purchase is a second code.
    expect(await mint("pi_GIFT0000000002")).not.toBe(code);
  });

  it("still reaches hello@ once when the lead write fails and Stripe retries", async () => {
    const key = ctx.env.LEADS_KEY;
    delete ctx.env.LEADS_KEY;
    expect((await deliverGift()).status).toBe(500);
    expect(mails).toHaveLength(1);
    expect(clientMails).toHaveLength(2);
    ctx.env.LEADS_KEY = key;
    expect((await deliverGift()).status).toBe(200);
    expect(mails).toHaveLength(1);
    // The retry mails nobody again.
    expect(clientMails).toHaveLength(2);
    expect(mails[0].text).toMatch(/Code: JG-/);
    // A plain payment line, never one that settles an invoice.
    const lead = await leadOf(ctx.env.INBOX as FakeKV, ASK.buyerEmail);
    expect(lead?.events?.some((e) => e.kind === "payment" && e.amount === 250)).toBe(true);
  });

  it("mints even when gifts are switched off, so a paid gift is never lost", async () => {
    delete ctx.env.GIFTS_ON;
    expect((await deliverGift()).status).toBe(200);
    expect(mails).toHaveLength(1);
  });
});

const ask = (code: string) => check(new Request(`https://juliangigola.com/api/gift/${code}`), { params: Promise.resolve({ code }) });

describe("GET /api/gift/<code>", () => {
  it("says a good code's size and date and nothing about who bought it", async () => {
    const code = await mint();
    const body = await (await ask(code.toLowerCase())).json();
    expect(body).toEqual({
      valid: true,
      cents: 25000,
      expires: new Date(Date.now() + 365 * 864e5).toISOString(),
      sessionType: "portraits",
      kind: "deposit",
      label: "Portraits",
    });
    const full = await mint("pi_FULL1234567890", { sessionType: "digitals", giftKind: "full", cents: 30000 });
    expect(await (await ask(full)).json()).toMatchObject({
      valid: true,
      cents: 30000,
      sessionType: "digitals",
      kind: "full",
      label: "Studio digitals",
    });
  });

  it("says no to an unknown or malformed code, and is off with the flag", async () => {
    expect(await (await ask("JG-AAAA-AAAA")).json()).toEqual({ valid: false, reason: "none" });
    expect(await (await ask("nope")).json()).toEqual({ valid: false, reason: "none" });
    delete ctx.env.GIFTS_ON;
    expect((await ask("JG-AAAA-AAAA")).status).toBe(503);
  });
});

describe("POST /api/deposit with a gift code", () => {
  it("books with no card and no intent, and the code works once", async () => {
    const code = await mint();
    const res = await redeem(code);
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toMatchObject({ gift: true, status: "booked", amount: 0, currency: "usd", booking: { start: START } });
    expect(insertedEvents()).toBe(1);
    expect(calls.some((c) => c.url.endsWith("/payment_intents"))).toBe(false);
    // The record says the deposit was paid, by the gift.
    const { record } = await lockOp(lock(), "get", out.booking.uid);
    expect(record).toMatchObject({ intent: `gift:${code}:1`, deposit: DEPOSITS.portraits });
    expect(mails.some((m) => m.subject.startsWith("Booked with a gift"))).toBe(true);
    // Spent: refused for anyone else, at the field and at the deposit step.
    expect(await (await redeem(code, { ...BODY, email: "other@example.com" })).json()).toMatchObject({
      code: "gift",
      error: "That gift has already been used.",
    });
    expect(insertedEvents()).toBe(1);
    const read = await lockOp(lock(), "giftRead", code);
    expect(read.gift!.redeemed).toMatchObject({ intent: `gift:${code}:1`, booking: out.booking.uid });
  });

  it("answers the same booking when the same request repeats, without a second event", async () => {
    const code = await mint();
    const first = await (await redeem(code)).json();
    const again = await redeem(code);
    expect(again.status).toBe(200);
    expect((await again.json()).booking.uid).toBe(first.booking.uid);
    expect(insertedEvents()).toBe(1);
    // Nothing is mailed or filed twice: the booker's confirmation went once, the gift's two mails once each.
    expect(mails.filter((m) => m.subject.startsWith("Booked with a gift"))).toHaveLength(1);
    expect(sentTo(BODY.email)).toHaveLength(1);
    expect(sentTo("ana@example.com")).toHaveLength(1);
    expect(sentTo("sam@example.com")).toHaveLength(1);
    expect(clientMails).toHaveLength(3);
  });

  it("gives a spent code's booking to no one else, and a forfeited cancel keeps the code used", async () => {
    const code = await mint();
    const first = await (await redeem(code)).json();
    expect((await redeem(code, { ...BODY, email: "other@example.com" })).status).toBe(409);
    const { record } = await lockOp(lock(), "get", first.booking.uid);
    await lockOp(lock(), "cancel", record!.id);
    // Cancelled under 24 hours: the code is used up, for the same person too.
    await cancelBooking(ctx.env as never, record!, soon(record!, 12), "client");
    const again = await redeem(code);
    expect(again.status).toBe(409);
    expect((await again.json()).error).toBe("That gift has already been used.");
  });

  it("is not blocked by the tab's own hold from trying a card first", async () => {
    const code = await mint();
    const hold = crypto.randomUUID();
    const post = (body: object) =>
      start(new Request("https://juliangigola.com/api/deposit", { method: "POST", body: JSON.stringify(body) }));
    expect((await post({ ...BODY, hold, shown: DEPOSITS.portraits })).status).toBe(200);
    expect((await post({ ...BODY, hold, gift: code })).status).toBe(200);
    expect(insertedEvents()).toBe(1);
  });

  it("books only the session it was bought for, and says so", async () => {
    const code = await mint();
    const res = await redeem(code, { ...BODY, slug: "digitals" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That gift is for a portrait session. Pick that session to use it.", code: "gift_session" });
    expect(insertedEvents()).toBe(0);
    expect((await readCode(code)).redeemed).toBeUndefined();
    // The lock refuses it too, whatever the route let through.
    expect(await lockOp(lock(), "giftBook", { code, live: false, booking: { ...BODY, slug: "digitals", deposit: 150 } })).toEqual({
      ok: false,
      reason: "session",
    });
    expect((await redeem(code)).status).toBe(200);
  });

  it("covers the deposit of a digitals gift, and nothing else", async () => {
    const code = await mint("pi_DIG1234567890", { sessionType: "digitals", cents: 15000 });
    const out = await (await redeem(code, { ...BODY, slug: "digitals" })).json();
    const record = (await lockOp(lock(), "get", out.booking.uid)).record!;
    expect(record).toMatchObject({ deposit: DEPOSITS.digitals });
    expect(record.paidInFull).toBeUndefined();
    expect((await redeem(code, { ...BODY, slug: "headshots", start: START })).status).toBe(409);
  });

  it("does not cover the deposit Portraits raise, a full digitals gift included, and is not spent", async () => {
    const both = { ...BODY, slug: "digitals", extras: "editorial" };
    for (const [id, giftKind, cents] of [
      ["pi_DIGA123456789", "deposit", DEPOSITS.digitals * 100],
      ["pi_DIGB123456789", "full", PRICES.digitals * 100],
    ] as const) {
      const code = await mint(id, { sessionType: "digitals", giftKind, cents });
      const res = await redeem(code, both);
      expect([res.status, (await res.json()).code]).toEqual([409, "gift_short"]);
      expect((await readCode(code)).redeemed).toBeUndefined();
    }
    expect(insertedEvents()).toBe(0);
  });

  it("pays a whole session with a full gift: no card, marked paid in full, nothing due on the day", async () => {
    const code = await mint("pi_FULLH12345678", { sessionType: "headshots", giftKind: "full", cents: 40000 });
    const out = await (await redeem(code, { ...BODY, slug: "headshots" })).json();
    expect(out).toMatchObject({ gift: true, status: "booked", amount: 0 });
    const record = (await lockOp(lock(), "get", out.booking.uid)).record!;
    expect(record).toMatchObject({ intent: `gift:${code}:1`, deposit: 400, paidInFull: "gift" });
    expect(calls.some((c) => c.url.endsWith("/payment_intents"))).toBe(false);
    // hello@, the booker's lead and the client's confirmation all say it.
    const note = mails.find((m) => m.subject.startsWith("Booked with a gift"))!;
    expect(note.text).toContain("Paid with gift code " + code + " ($400 of the $400). No card was charged.");
    expect(note.text).toContain("Paid in full by gift: nothing is due on the day.");
    const lead = await leadOf(ctx.env.INBOX as FakeKV, BODY.email);
    expect(lead).toMatchObject({ paidInFull: "gift" });
    expect(lead?.quote).toBeUndefined();
    expect(sentTo(BODY.email)).toHaveLength(1);
    const mail = sentTo(BODY.email)[0].text;
    expect(mail).toContain("Paid in full: $400.00");
    expect(mail).toContain("Gift code: " + code);
    expect(mail).toContain(
      `Paid with gift code ${code}, in full. Nothing is due on the day. Cancel 24 hours or more before and I restore the code.`,
    );
    expect(mail).not.toMatch(/The balance is due|Deposit paid|\u2014|!/);
  });

  it("a full gift pays the session and not its extras: every mail names what is left", async () => {
    const code = await mint("pi_FULLX12345678", { sessionType: "headshots", giftKind: "full", cents: 40000 });
    await redeem(code, { ...BODY, slug: "headshots", extras: "time" });
    const note = mails.find((m) => m.subject.startsWith("Booked with a gift"))!;
    expect(note.text).toContain(`The gift paid the session. The extras are due after the shoot: $${EXTRAS.time}.`);
    expect(note.text).not.toContain("nothing is due");
    const mail = sentTo(BODY.email)[0].text;
    expect(mail).toContain("Session paid: $400.00");
    expect(mail).toContain(`which covers the session. Your extras, $${EXTRAS.time}, are due after the shoot.`);
    expect(mail).not.toMatch(/Nothing is due|Paid in full/);
  });

  it.each([
    ["deposit", DEPOSITS.portraits],
    ["full", PRICES.portraits],
  ] as const)("a %s gift still books with extras, which stay whole on the balance", async (giftKind, worth) => {
    const code = await mint("pi_GIFTX1234567", { giftKind, cents: worth * 100 });
    const res = await redeem(code, { ...BODY, extras: "backdrop", where: "Your location: Oakland" });
    expect(res.status).toBe(200);
    const record = (await lockOp(lock(), "get", (await res.json()).booking.uid)).record!;
    expect(record).toMatchObject({ deposit: worth, total: PRICES.portraits + EXTRAS.backdrop });
    expect(sentTo(BODY.email)[0].text).toContain(`$${PRICES.portraits + EXTRAS.backdrop - worth}`);
  });

  it("leaves a deposit gift's booking with its balance and quote", async () => {
    const code = await mint();
    await redeem(code);
    const lead = await leadOf(ctx.env.INBOX as FakeKV, BODY.email);
    expect(lead?.paidInFull).toBeUndefined();
    expect(lead?.quote).toBe(PRICES.portraits);
    expect(sentTo(BODY.email)).toHaveLength(1);
    const mail = sentTo(BODY.email)[0].text;
    expect(mail).toContain(
      `Paid with gift code ${code}. The balance, $${PRICES.portraits - DEPOSITS.portraits}, is due after the shoot. Cancel 24 hours or more before and I restore the code.`,
    );
  });

  it("leaves the code unspent when the time is gone", async () => {
    const code = await mint();
    open = false;
    const res = await redeem(code);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("taken");
    expect((await lockOp(lock(), "giftRead", code)).gift!.redeemed).toBeUndefined();
    open = true;
    expect((await redeem(code)).status).toBe(200);
  });

  it("refuses an unknown code, a malformed one and an expired one, booking nothing", async () => {
    const unknown = await redeem("JG-AAAA-AAAA");
    expect(unknown.status).toBe(409);
    expect((await unknown.json()).error).toBe("That code is not right. Check it and try again.");
    expect((await redeem("nope")).status).toBe(409);
    expect((await redeem(5)).status).toBe(409);
    const old = (
      await lockOp(lock(), "giftMint", {
        intent: "pi_OLD123456789",
        sessionType: "portraits",
        kind: "deposit",
        cents: 25000,
        buyer: { name: "Old", email: "old@example.com" },
        now: Date.now() - 400 * 864e5,
      })
    ).gift;
    const expired = await redeem(old.code);
    expect(expired.status).toBe(409);
    expect((await expired.json()).error).toBe("That gift has expired.");
    expect(insertedEvents()).toBe(0);
  });

  it("is off with the flag, and an empty gift field is an ordinary deposit", async () => {
    const code = await mint();
    delete ctx.env.GIFTS_ON;
    expect((await redeem(code)).status).toBe(503);
    expect((await redeem("", { ...BODY, shown: DEPOSITS.portraits })).status).toBe(200);
    expect(calls.some((c) => c.url.endsWith("/payment_intents"))).toBe(true);
  });

  it("refuses a full gift that does not even reach the deposit (a part payment is not built)", async () => {
    const small = (
      await lockOp(lock(), "giftMint", {
        intent: "pi_SMALL12345678",
        sessionType: "portraits",
        kind: "full",
        cents: 5000,
        buyer: { name: "S", email: "s@example.com" },
      })
    ).gift;
    const res = await redeem(small.code);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("gift_short");
    expect(insertedEvents()).toBe(0);
  });

  it("cancels a gift-paid booking without asking Stripe, restores the code and tells hello@", async () => {
    const code = await mint();
    const out = await (await redeem(code)).json();
    const { record } = await lockOp(lock(), "get", out.booking.uid);
    calls.length = 0;
    const r = await cancelBooking(ctx.env as never, record!, record!, "client");
    expect(r).toEqual({ refunded: undefined, back: 0, restored: { code, cents: 25000 } });
    expect(stripeCalls()).toEqual([]);
    expect(mails.at(-1)!.text).toContain(
      `Paid with gift code ${code}: nothing went back to a card. The code is restored in full ($250) and works again.`,
    );
  });
});

/** The booking as it stood `hours` before its start, for the cancel's refund rule. */
const soon = (r: BookingRecord, hours: number): BookingRecord => ({
  ...r,
  start: new Date(Date.now() + hours * 36e5).toISOString(),
  firstStart: new Date(Date.now() + hours * 36e5).toISOString(),
});
const book = async (code: string, body: object = BODY) => {
  const out = await (await redeem(code, body)).json();
  return (await lockOp(lock(), "get", out.booking.uid)).record!;
};
const refund = async (pi = GIFT_PI, over: object = {}) => {
  const body = JSON.stringify({
    type: "charge.refunded",
    data: {
      object: { id: "ch_1", payment_intent: pi, amount: 25000, amount_refunded: 25000, receipt_email: ASK.buyerEmail, ...over },
      previous_attributes: { amount_refunded: 0 },
    },
  });
  return hook(
    new Request("https://juliangigola.com/api/stripe", { method: "POST", body, headers: { "stripe-signature": await signed(body) } }),
  );
};
const refundNotes = () => mails.filter((m) => m.subject.startsWith("Gift refunded"));
const readCode = async (code: string) => (await lockOp(lock(), "giftRead", code)).gift!;
const PINNED = "2026-11-11T20:00:00Z";
const BAD = /\u2014|!|back to your card/;

describe("cancelling a gift-paid booking restores the code", () => {
  it("restores the code at its value, and it books fresh, again and again", async () => {
    const code = await mint();
    const one = await book(code);
    await lockOp(lock(), "cancel", one.id);
    const out = await cancelBooking(ctx.env as never, one, one, "client");
    expect(out).toEqual({ refunded: undefined, back: 0, restored: { code, cents: 25000 } });
    const g = await readCode(code);
    expect(g.redeemed).toBeUndefined();
    expect(g.cents).toBe(25000);
    expect(g.expires).toBe(new Date(Date.now() + 365 * 864e5).toISOString());
    expect(await (await ask(code)).json()).toMatchObject({ valid: true, cents: 25000 });
    // The lead's cancel line says what became of the code, with no refund line.
    const lead = await leadOf(ctx.env.INBOX as FakeKV, BODY.email);
    expect(lead?.events?.find((e) => e.kind === "cancel")?.note).toContain("Gift code restored ($250)");
    expect(lead?.events?.some((e) => e.kind === "refund")).toBe(false);
    // The next spend is a fresh booking, not the old cancelled one.
    const two = await book(code);
    expect(two.id).not.toBe(one.id);
    expect(two.intent).toBe(`gift:${code}:2`);
    expect(insertedEvents()).toBe(2);
    expect((await readCode(code)).redeemed).toMatchObject({ booking: two.id });
    // A repeat of that live request is still answered, not booked again.
    const repeat = await (await redeem(code)).json();
    expect(repeat.booking.uid).toBe(two.id);
    expect(insertedEvents()).toBe(2);
    // Cancel the second: restored again, and a third spend books.
    await lockOp(lock(), "cancel", two.id);
    expect((await cancelBooking(ctx.env as never, two, two, "client")).restored).toEqual({ code, cents: 25000 });
    expect((await book(code)).intent).toBe(`gift:${code}:3`);
  });

  it("restores a full gift at its full value, for its own session", async () => {
    const code = await mint("pi_FULLP12345678", { sessionType: "portraits", giftKind: "full", cents: 65000 });
    const one = await book(code);
    expect(one.paidInFull).toBe("gift");
    await lockOp(lock(), "cancel", one.id);
    const out = await cancelBooking(ctx.env as never, one, soon(one, 36), "client");
    expect(out.restored).toEqual({ code, cents: 65000 });
    const sent = (clientMails.at(-1) as { text: string }).text;
    expect(sent).toContain(`Code: ${code}, worth $650, good until `);
    expect(sent).toContain("It works for a portrait session at juliangigola.com/book.");
    expect(await (await ask(code)).json()).toMatchObject({ valid: true, cents: 65000, kind: "full", sessionType: "portraits" });
    // It books fresh, and again paid in full.
    expect((await book(code)).paidInFull).toBe("gift");
  });

  it("restores through the lock once: a second call finds no mark and does nothing", async () => {
    const code = await mint();
    const one = await book(code);
    const first = { code, booking: one.id, share: 0.9 };
    expect((await lockOp(lock(), "giftRestore", first)).restored).toMatchObject({ cents: 25000, expired: false });
    expect((await lockOp(lock(), "giftRestore", first)).restored).toBeNull();
    // Another booking's id never restores it, and no share restores nothing.
    const two = await book(code);
    expect((await lockOp(lock(), "giftRestore", { code, booking: one.id, share: 1 })).restored).toBeNull();
    expect((await lockOp(lock(), "giftRestore", { code, booking: two.id, share: 0 })).restored).toBeNull();
    expect((await readCode(code)).redeemed).toMatchObject({ booking: two.id });
  });

  it("keeps the code used when cancelled under 24 hours, and says so", async () => {
    const code = await mint();
    const one = await book(code);
    await lockOp(lock(), "cancel", one.id);
    const out = await cancelBooking(ctx.env as never, one, soon(one, 12), "client");
    expect(out).toEqual({ refunded: undefined, back: 0, restored: null });
    expect((await readCode(code)).redeemed).toMatchObject({ booking: one.id });
    expect(mails.at(-1)!.text).toContain("Under 24 hours: the code stays used.");
    const sent = (clientMails.at(-1) as { text: string }).text;
    expect(sent).toContain(`so your gift code ${code} was used and is not restored.`);
    expect(sent).not.toMatch(BAD);
    expect((await redeem(code)).status).toBe(409);
  });

  it("restores the whole code 24 to 48 hours out too (option B), never a part", async () => {
    expect(restoredCents(25000, 0.9)).toBe(25000);
    expect(restoredCents(25000, 0.7)).toBe(25000);
    expect(restoredCents(25000, 0)).toBe(0);
    const code = await mint();
    const one = await book(code);
    const out = await cancelBooking(ctx.env as never, one, soon(one, 36), "client");
    expect(out.restored).toEqual({ code, cents: 25000 });
    const sent = (clientMails.at(-1) as { text: string }).text;
    expect(sent).toContain(`Your gift code was restored, not refunded to a card. Code: ${code}, worth $250, good until `);
    expect(sent).toContain("It works for a portrait session at juliangigola.com/book.");
    expect(sent).not.toMatch(BAD);
    expect(sent).not.toContain("70%");
  });

  it("restores in full when Julian cancels from the desk, whatever the hour", async () => {
    const code = await mint();
    const one = await book(code);
    await lockOp(lock(), "cancel", one.id);
    const out = await cancelBooking(ctx.env as never, one, soon(one, 5), "julian");
    expect(out.restored).toEqual({ code, cents: 25000 });
    expect((await readCode(code)).redeemed).toBeUndefined();
    expect((clientMails.at(-1) as { text: string }).text).toContain(
      "I had to cancel this one, and I\u2019m sorry for the change. Your gift code was restored",
    );
    expect(mails.at(-1)!.subject).toMatch(/^Cancelled by you: Portraits, .*QA Test$/);
  });

  it("does not restore on a no-show", async () => {
    const code = await mint();
    const one = await book(code);
    vi.setSystemTime(new Date(Date.parse(START) + 36e5));
    try {
      expect((await deskAction(ctx.env as never, one.id, "no-show")).status).toBe(200);
    } finally {
      vi.setSystemTime(new Date(PINNED));
    }
    expect((await readCode(code)).redeemed).toMatchObject({ booking: one.id });
    // Only the gift's two mails and the booking confirmation: a no-show mails the client nothing.
    expect(sentTo(BODY.email)).toHaveLength(1);
    expect(clientMails).toHaveLength(3);
  });

  it("restores a code that has since expired, and the mail says it expired", async () => {
    const code = await mint();
    const one = await book(code);
    await lockOp(lock(), "cancel", one.id);
    vi.setSystemTime(new Date(Date.now() + 366 * 864e5));
    try {
      expect((await cancelBooking(ctx.env as never, one, soon(one, 5), "julian")).restored).toEqual({ code, cents: 25000 });
      expect(await (await ask(code)).json()).toEqual({ valid: false, reason: "expired" });
    } finally {
      vi.setSystemTime(new Date(PINNED));
    }
    const sent = (clientMails.at(-1) as { text: string }).text;
    expect(sent).toContain(`I restored your gift code ${code}, but it expired on November 11, 2027, so it can no longer be used.`);
  });

  it("tells hello@ to restore by hand when the code cannot be restored", async () => {
    const code = await mint();
    const one = await book(code);
    await lockOp(lock(), "cancel", one.id);
    // A booking that does not own the mark finds nothing to restore.
    const out = await cancelBooking(ctx.env as never, { ...one, id: "someoneelse00000" }, one, "client");
    expect(out.restored).toBeNull();
    expect(mails.at(-1)!.text).toContain(`Restoring it FAILED: restore ${code} by hand.`);
    expect((clientMails.at(-1) as { text: string }).text).toContain("I\u2019ll restore it by hand and email you.");
  });
});

describe("the buyer's copy and the test flag", () => {
  it("stores the buyer's copy once, with the recipient's mail, and sends each once", async () => {
    const code = await mint();
    const first = await readCode(code);
    expect(first.mail.to).toBe("ana@example.com");
    expect(first.copy).toMatchObject({ to: "sam@example.com", subject: "Copy: your gift to Ana" });
    expect(first.copy!.text).toContain(code);
    expect(first.copy!.text).toContain("I sent the code to ana@example.com.");
    expect(first.copy!.text).not.toMatch(BAD);
    expect((await deliverGift()).status).toBe(200);
    expect(await readCode(code)).toEqual(first);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(`Code: ${code}`);
    expect(mails[0].text).toContain("ana@example.com");
    expect(mails[0].text).toContain("sam@example.com");
    // Sent as stored, each to its own address, and not again on the second delivery.
    expect(clientMails).toHaveLength(2);
    expect(sentTo("ana@example.com")[0]).toMatchObject({ subject: first.mail.subject, text: first.mail.text });
    expect(sentTo("sam@example.com")[0]).toMatchObject({ subject: first.copy!.subject, text: first.copy!.text });
  });

  it("words the gift mails by session and kind, short, first person", async () => {
    const dep = await readCode(await mint());
    expect(dep.mail.subject).toBe("Sam Buyer gave you a portrait session");
    expect(dep.mail.text).toContain("Sam Buyer gave you a portrait session with me.");
    expect(dep.mail.text).toContain(
      "It covers the $250 deposit on a portrait session. The balance is due after the shoot. Pick a time at juliangigola.com/book and enter the code at the deposit step.",
    );
    const full = await readCode(await mint("pi_FULLM12345678", { sessionType: "graduation", giftKind: "full", cents: 40000 }));
    expect(full.mail.subject).toBe("Sam Buyer gave you a graduation session");
    expect(full.mail.text).toContain("It pays for a graduation session in full, $400. Nothing is due on the day.");
    expect(full.copy!.text).toContain("It pays for a graduation session in full, $400. Nothing is due on the day.");
    expect(full.copy!.text).toContain("I sent the code to ana@example.com.");
    for (const m of [dep.mail, dep.copy!, full.mail, full.copy!]) expect(m.text + m.subject).not.toMatch(BAD);
  });

  it("makes no copy when there is no recipient, or the recipient is the buyer", async () => {
    const buyer = { name: "S", email: "s@example.com" };
    const a = (
      await lockOp(lock(), "giftMint", { intent: "pi_SELF123456789", sessionType: "portraits", kind: "deposit", cents: 25000, buyer })
    ).gift;
    expect(a.copy).toBeUndefined();
    const b = (
      await lockOp(lock(), "giftMint", {
        intent: "pi_SELF223456789",
        sessionType: "portraits",
        kind: "deposit",
        cents: 25000,
        buyer,
        to: { email: "S@example.com" },
      })
    ).gift;
    expect(b.copy).toBeUndefined();
  });

  it("flags a gift bought under a test key, and refuses it whenever the key is live", async () => {
    const code = await mint();
    const g = await readCode(code);
    expect(g.test).toBe(true);
    expect(isLiveKey("sk_test_x")).toBe(false);
    expect(isLiveKey("sk_live_x")).toBe(true);
    expect(spentWhy(g, Date.now(), true)).toBe("none");
    expect(spentWhy(g, Date.now(), false)).toBeNull();
    const body = { code, booking: { ...BODY, deposit: 250 } };
    expect(await lockOp(lock(), "giftBook", { ...body, live: true })).toEqual({ ok: false, reason: "none" });
    expect(insertedEvents()).toBe(0);
    expect((await readCode(code)).redeemed).toBeUndefined();
    expect((await lockOp(lock(), "giftBook", { ...body, live: false })).ok).toBe(true);
  });

  it("does not flag a gift bought under a live key", async () => {
    ctx.env.STRIPE_SECRET_KEY = "sk_live_x";
    const code = await mint();
    const g = await readCode(code);
    expect(g.test).toBeUndefined();
    expect(spentWhy(g, Date.now(), true)).toBeNull();
  });
});

describe("a refunded gift purchase voids its code", () => {
  it("makes an unspent code unusable, says so once, and ignores a repeat", async () => {
    const code = await mint();
    expect((await refund()).status).toBe(200);
    expect((await readCode(code)).void).toBeDefined();
    expect(spentWhy(await readCode(code))).toBe("used");
    expect(await (await ask(code)).json()).toEqual({ valid: false, reason: "used" });
    const res = await redeem(code);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("That gift has already been used.");
    expect(insertedEvents()).toBe(0);
    expect(refundNotes()).toHaveLength(1);
    expect(refundNotes()[0].text).toContain("It had not been spent.");
    expect(refundNotes()[0].text).toContain(code);
    // Stripe says it again: still void, no second note.
    const at = (await readCode(code)).void;
    expect((await refund()).status).toBe(200);
    expect((await readCode(code)).void).toBe(at);
    expect(refundNotes()).toHaveLength(1);
  });

  it("leaves a booking the code already made, and tells hello@ it was refunded after it was spent", async () => {
    const code = await mint();
    const one = await book(code);
    expect((await refund()).status).toBe(200);
    expect((await lockOp(lock(), "get", one.id)).record!.cancelled).toBeUndefined();
    expect(refundNotes()[0].text).toContain(`It was already spent on booking ${one.id}. That booking stands`);
    // Cancelling it later restores nothing: the code is void.
    await lockOp(lock(), "cancel", one.id);
    const out = await cancelBooking(ctx.env as never, one, one, "client");
    expect(out.restored).toBeNull();
    expect((await readCode(code)).redeemed).toMatchObject({ booking: one.id });
    expect((clientMails.at(-1) as { text: string }).text).toContain(
      `Your gift code ${code} cannot be restored, because the gift was refunded.`,
    );
    expect(mails.at(-1)!.text).toContain("The gift purchase was refunded, so the code is void and was not restored.");
  });

  it("voids on a partial refund too, and only a gift", async () => {
    const code = await mint();
    // A refund of some other payment finds no gift.
    expect((await refund("pi_NOTAGIFT123456")).status).toBe(200);
    expect(refundNotes()).toEqual([]);
    expect((await readCode(code)).void).toBeUndefined();
    expect((await refund(GIFT_PI, { amount_refunded: 5000 })).status).toBe(200);
    expect((await readCode(code)).void).toBeTruthy();
    expect(mails.at(-1)!.text).toContain("partly refunded ($50)");
    expect((await redeem(code)).status).not.toBe(200);
  });
});

describe("the lock, and what a gift covers at spend time", () => {
  it("lets one of two racing tries book a code, and answers the other as used", async () => {
    const code = await mint();
    const go = (email: string) => lockOp(lock(), "giftBook", { code, live: false, booking: { ...BODY, email, deposit: 250 } });
    const [a, b] = await Promise.all([go("a@example.com"), go("b@example.com")]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect([a, b].find((r) => !r.ok)).toEqual({ ok: false, reason: "used" });
    expect(insertedEvents()).toBe(1);
  });

  it("covers a deposit gift's session deposit whatever the deposit is now", async () => {
    // Bought when the portraits deposit was less than it is now.
    const code = await mint("pi_OLDDEP1234567", { cents: DEPOSITS.portraits * 100 - 5000 });
    const res = await redeem(code);
    expect(res.status).toBe(200);
    const out = await res.json();
    expect((await lockOp(lock(), "get", out.booking.uid)).record).toMatchObject({ deposit: DEPOSITS.portraits });
    expect(await (await ask(code)).json()).toMatchObject({ valid: false, reason: "used" });
    // the desk says what was booked, though a gift logs no payment
    expect(depositOfLead((await leadOf(ctx.env.INBOX as FakeKV, BODY.email))!)).toBe(DEPOSITS.portraits);
  });

  it("pays a whole Graduation with a full gift bought at the old $400", async () => {
    const code = await mint("pi_GRAD40012345678", { sessionType: "graduation", giftKind: "full", cents: 40000 });
    const res = await redeem(code, { ...BODY, slug: "graduation" });
    expect(res.status).toBe(200);
    const { record } = await lockOp(lock(), "get", (await res.json()).booking.uid);
    expect(record).toMatchObject({ deposit: 400, paidInFull: "gift" });
    expect(sentTo(BODY.email)[0].text).toContain("Paid in full: $400.00");
  });

  it("still holds a full gift to its own value", async () => {
    const code = await mint("pi_FULL5000123456", { giftKind: "full", cents: 5000 });
    expect(((await (await redeem(code)).json()) as { code: string }).code).toBe("gift_short");
  });
});

describe("a booking's paid-in-full mark follows that booking", () => {
  const rec = (o: Partial<BookingRecord>): BookingRecord => ({
    id: "rec1",
    eventId: "e",
    slug: "portraits",
    session: "Portraits",
    start: START,
    end: START,
    timeZone: "America/Los_Angeles",
    name: "QA Test",
    email: BODY.email,
    at: new Date().toISOString(),
    ...o,
  });

  it("is dropped by a cancel and by the next booking, so a card booking never reads paid by gift", async () => {
    const full = await mint("pi_FULLC12345678", { giftKind: "full", cents: 65000 });
    const one = await book(full);
    const inbox = ctx.env.INBOX as FakeKV;
    expect((await leadOf(inbox, BODY.email))?.paidInFull).toBe("gift");
    await lockOp(lock(), "cancel", one.id);
    await cancelBooking(ctx.env as never, one, soon(one, 36), "client");
    expect((await leadOf(inbox, BODY.email))?.paidInFull).toBeUndefined();
    // Then a card-deposit booking.
    await recordBooking(
      ctx.env as never,
      rec({ id: "card1", intent: "pi_CARD12345678", deposit: 250 }),
      "https://dashboard.stripe.com/test/payments/pi_CARD12345678",
    );
    expect((await leadOf(inbox, BODY.email))?.paidInFull).toBeUndefined();
  });

  it("is replaced by the next booking even with no cancel between", () => {
    const at = new Date().toISOString();
    const a = applyLeadEvent(null, "x@example.com", { event: { at, kind: "booking", ref: "1" }, paidInFull: "gift" });
    expect(a.paidInFull).toBe("gift");
    const b = applyLeadEvent(a, "x@example.com", { event: { at, kind: "booking", ref: "2" } });
    expect(b.paidInFull).toBeUndefined();
    // Other events leave it alone; a cancel clears it.
    expect(applyLeadEvent(a, "x@example.com", { event: { at, kind: "mail", ref: "m" } }).paidInFull).toBe("gift");
    expect(applyLeadEvent(a, "x@example.com", { event: { at, kind: "cancel", ref: "c" } }).paidInFull).toBeUndefined();
  });
});
