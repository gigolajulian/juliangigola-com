import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, FakeStore, fakeLock, LEADS_KEY, leadOf, GOOGLE_OAUTH as OAUTH } from "../fakes";
import { forgetToken } from "@/lib/google";
import { clientView, depositPaid } from "@/lib/booking/engine";
import { DEPOSIT, depositFor, DEPOSIT_SESSIONS, isDeposit } from "@/lib/leads/deposit-terms";
import { amountOf } from "@/lib/booking/deposit";
import { BOOK_ROWS } from "@/lib/home/data";
import { priceLabel, SESSIONS } from "@/lib/booking/catalog";
import { BookingLock } from "@/worker/booking-lock";
import { recordLead } from "@/lib/leads/lead-store";
import { DEFAULTS } from "@/lib/proofs/proof-model";
import { termsOf } from "@/lib/proofs/terms";
import { depositWith } from "@/lib/booking/extras";
import { depositOfLead } from "@/lib/leads/invoice";
import { fieldsOf } from "@/lib/leads/doc-send";
import { DEPOSITS, EXTRAS, half, PRICES, share, TEST_PHOTOS, TEST_TOGETHER, TOGETHER } from "@/tests/prices";

// Pinned clock, as in booking/manage-booking.test.ts: hours and the 48h window must not depend on the day.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-11T20:00:00Z"));

/* The deposit by session, each its own (content/rates.json). Through the real routes with Stripe and
   Google mocked: the intent's amount comes from the slug, the webhook
   books it, every mail and log says what was paid, and a cancel returns it. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
// What a route hands waitUntil, so the webhook's mails can be awaited like the Worker would let them finish.
const pending = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx, (p) => pending.push(p)));
const { POST: start } = await import("@/app/api/deposit/route");
const { POST: stripeHook } = await import("@/app/api/stripe/route");
const hook = async (r: Request) => {
  const res = await stripeHook(r);
  await Promise.all(pending.splice(0));
  return res;
};
const { POST: change } = await import("@/app/api/booking/[id]/route");

const WHSEC = "whsec_test";
const PI = "pi_TEST1234567890";
// A Wednesday 10 AM Pacific, a week out.
const WHEN = "2026-11-18T18:00:00.000Z";

let busy: { start: string; end: string; id: string }[];
let stripeCalls: { url: string; form: URLSearchParams }[];
let events: { description: string }[];
let client: FakeEmail;
let mail: FakeEmail;

beforeEach(() => {
  forgetToken();
  busy = [];
  stripeCalls = [];
  events = [];
  client = new FakeEmail();
  mail = new FakeEmail();
  ctx.env = {
    GCAL_OAUTH: OAUTH,
    BOOKING_SECRET: "booking-secret-for-tests",
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: new FakeStore() }, { GCAL_OAUTH: OAUTH })),
    INBOX: new FakeKV(),
    LEADS_KEY,
    CLIENT_EMAIL: client,
    EMAIL: mail,
    STRIPE_SECRET_KEY: "sk_test_x",
    STRIPE_WEBHOOK_SECRET: WHSEC,
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    const method = init?.method ?? "GET";
    if (url.startsWith("https://api.stripe.com")) {
      stripeCalls.push({ url, form: new URLSearchParams(String(init?.body ?? "")) });
      return Response.json(
        url.endsWith("/payment_intents") ? { id: PI, client_secret: `${PI}_secret_x` } : { id: "x", status: "succeeded" },
      );
    }
    if (url.includes("/freeBusy")) return Response.json({ calendars: { primary: { busy } } });
    if (method === "POST" && url.includes("/events")) {
      const body = JSON.parse(String(init!.body));
      events.push(body);
      busy.push({ start: body.start.dateTime, end: body.end.dateTime, id: `ev${busy.length}` });
      return Response.json({ id: busy.at(-1)!.id });
    }
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (method === "PATCH") return Response.json({ id: "ev0" });
    if (url.includes("/events")) return Response.json({ items: [] });
    return Response.json({}, { status: 404 });
  });
});

const body = (slug: string, extras?: string, where = "Studio") => ({
  slug,
  ...(extras ? { extras } : {}),
  start: WHEN,
  timeZone: "America/Los_Angeles",
  name: "QA Test",
  email: "qa@example.com",
  phone: "+14085550100",
  where,
  amount: 1,
});
/** `shown`: the deposit the page had on its button; null for a page from before it said. */
const open = (slug: string, extras?: string, shown: number | null = depositWith(slug, extras), where?: string) =>
  start(
    new Request("https://juliangigola.com/api/deposit", {
      method: "POST",
      body: JSON.stringify({ ...body(slug, extras, where), ...(shown === null ? {} : { shown }) }),
    }),
  );

/** Stripe's signed `payment_intent.succeeded` for the intent the site just made, at `cents`. */
async function pay(slug: string, cents: number, over: { [k: string]: string } = {}) {
  // The slot hold rides on the intent as the site made it (`intentForm`), so the webhook may book the held time.
  const made = stripeCalls.find((c) => c.url.endsWith("/payment_intents"))?.form;
  const hold = made?.get("metadata[hold]");
  const extras = made?.get("metadata[extras]");
  const total = made?.get("metadata[total]");
  const metadata = {
    kind: "deposit",
    slug,
    start: WHEN,
    timeZone: "America/Los_Angeles",
    name: "QA Test",
    email: "qa@example.com",
    ...(hold && { hold }),
    ...(extras && { extras }),
    ...(total && { total }),
    ...over,
  };
  const raw = JSON.stringify({
    type: "payment_intent.succeeded",
    data: { object: { id: PI, amount: cents, amount_received: cents, currency: "usd", metadata } },
  });
  const at = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WHSEC), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${at}.${raw}`)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hook(
    new Request("https://juliangigola.com/api/stripe", { method: "POST", body: raw, headers: { "stripe-signature": `t=${at},v1=${sig}` } }),
  );
}

/** A change through the client's own link, a week ahead: refundable. */
async function act(body: { action: "cancel" } | { action: "reschedule"; start: string }) {
  const [, id, t] = String(client.sent.at(-1)!.text).match(/\/booking\/(\w+)\?t=([\w.-]+)&do=cancel/)!;
  return change(new Request(`https://juliangigola.com/api/booking/${id}`, { method: "POST", body: JSON.stringify({ t, ...body }) }), {
    params: Promise.resolve({ id }),
  });
}
const cancel = () => act({ action: "cancel" });
const money = async () =>
  (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!.events
    .filter((e) => e.kind === "payment" || e.kind === "refund")
    .map((e) => [e.kind, e.amount]);

describe("the amount is the session's, set on the server", () => {
  it.each(Object.entries(DEPOSITS).map(([slug, usd]) => [slug, usd * 100] as const))(
    "%s creates a %i cent intent, whatever amount the request names",
    async (slug, cents) => {
      const res = await open(slug);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ intentId: PI, amount: cents, currency: "usd" });
      expect(stripeCalls.find((c) => c.url.endsWith("/payment_intents"))!.form.get("amount")).toBe(String(cents));
    },
  );

  it("names the session and the person on the payment in Stripe", async () => {
    await open("headshots");
    const form = stripeCalls.find((c) => c.url.endsWith("/payment_intents"))!.form;
    // The clock is pinned to Nov 11, 2026, noon Pacific; the session is a week on.
    expect(form.get("description")).toMatch(/^Headshots deposit: QA Test\. Session Wed, Nov 18, .+\. Booked Nov 11, 2026\.$/);
    expect([form.get("metadata[name]"), form.get("metadata[slug]")]).toEqual(["QA Test", "headshots"]);
  });

  it("has a figure for every paid slug, and refuses any other", () => {
    for (const slug of DEPOSIT_SESSIONS) expect(amountOf(slug)).toBe(DEPOSIT[slug] * 100);
    expect(() => amountOf("studio-digitals")).toThrow();
    expect(() => amountOf("wedding-call")).toThrow();
  });

  it("takes the site's tagged dollar intent as a deposit at any amount, an old price included, and nothing untagged", () => {
    const pi = (amount: number) => ({ amount, currency: "usd", metadata: { kind: "deposit" } });
    expect([10000, 15000, 20000, 25000].every((a) => isDeposit(pi(a)))).toBe(true);
    // A card opened at a price changed since: still a deposit, so it books or is refunded, never logged as a plain payment.
    expect(isDeposit(pi(17500))).toBe(true);
    expect(isDeposit({ ...pi(20000), metadata: {} })).toBe(false);
    expect(isDeposit({ ...pi(20000), currency: "eur" })).toBe(false);
  });
});

describe.each([
  ["portraits", DEPOSITS.portraits],
  ["headshots", DEPOSITS.headshots],
  ["graduation", DEPOSITS.graduation],
  ["digitals", DEPOSITS.digitals],
])("%s end to end at $%i", (slug, usd) => {
  it("books, says the figure everywhere, and a cancel returns it", async () => {
    expect((await open(slug)).status).toBe(200);
    expect((await pay(slug, usd * 100)).status).toBe(200);

    // The client's confirmation, hello@'s note, the calendar event and the lead's log.
    const confirm = client.sent.at(-1)!;
    expect(String(confirm.text)).toContain(`Deposit paid: $${usd}.00`);
    expect(String(confirm.html)).toContain(`$${usd}.00`);
    // the old deposit, printed to the cent as a payment is: a balance may well be $100
    if (usd !== 100) expect(String(confirm.html)).not.toContain("$100.00");
    expect(mail.sent.at(-1)!.subject).toMatch(new RegExp(`^Deposit paid: .*\\$${usd}$`));
    expect(events[0].description).toContain(`Deposit paid on the site: $${usd} (ref ${PI}).`);
    expect(await money()).toEqual([["payment", usd]]);

    // A move keeps what was paid: the new confirmation says the same figure.
    busy = [];
    expect((await act({ action: "reschedule", start: "2026-11-25T18:00:00.000Z" })).status).toBe(200);
    expect(String(client.sent.at(-1)!.text)).toContain(`Deposit paid: $${usd}.00`);

    const res = await cancel();
    expect(await res.json()).toMatchObject({ refunded: true, record: { cancelled: true, paid: true, deposit: usd } });
    // A week ahead: 90% of what was paid goes back, 10% is the booking fee.
    const refund = stripeCalls.find((c) => c.url.endsWith("/refunds"))!;
    expect(refund.form.get("payment_intent")).toBe(PI);
    expect(refund.form.get("amount")).toBe(String(usd * 90));
    expect(String(client.sent.at(-1)!.text)).toContain(
      `$${share(usd, 90)} of your $${usd} deposit is refunded to your card. $${share(usd, 10)} is kept as the booking fee.`,
    );
    expect(await money()).toEqual([
      ["payment", usd],
      ["refund", share(usd, 90)],
    ]);
  });
});

describe("the photos line in the confirmation", () => {
  const book = async (slug: keyof typeof DEPOSITS) => {
    await open(slug);
    expect((await pay(slug, DEPOSITS[slug] * 100)).status).toBe(200);
    return String(client.sent.at(-1)!.text);
  };

  it.each([
    ["portraits", 15],
    ["headshots", 3],
    ["model-test", 5],
  ] as const)("%s says its count and the gallery's own price", async (slug, n) => {
    expect(await book(slug)).toContain(
      `Photos: ${n} retouched photos included. You can add more from your gallery for $${DEFAULTS.price} each.`,
    );
    // the gallery reads the same count off the lead
    const { events } = (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!;
    expect(events.find((e) => e.kind === "booking")!.photos).toBe(n);
  });

  it.each([
    ["graduation", 25],
    ["digitals", undefined],
  ] as const)("%s has none: no count of retouched photos", async (slug, n) => {
    expect(await book(slug)).not.toContain("Photos:");
    const { events } = (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!;
    expect(events.find((e) => e.kind === "booking")!.photos).toBe(n);
  });

  it("an earlier client has none: their gallery is $15", async () => {
    await recordLead(ctx.env as never, "qa@example.com", {
      event: { at: "2026-10-01T18:00:00Z", kind: "booking", ref: "earlier", note: "Headshots" },
      name: "Q",
    });
    const text = await book("portraits");
    expect(text).toContain("You’re in.");
    expect(text).not.toContain("Photos:");
  });
});

describe("extras", () => {
  it("half in the deposit, half on the balance: the event, the mails and the lead's quote carry them", async () => {
    await open("portraits", "rush,time,second");
    const form = stripeCalls.find((c) => c.url.endsWith("/payment_intents"))!.form;
    expect(form.get("amount")).toBe(String(half(PRICES.portraits + EXTRAS.time + EXTRAS.rush) * 100));
    // a second graduate is not for portraits
    expect(form.get("metadata[extras]")).toBe("time,rush");
    expect((await pay("portraits", half(PRICES.portraits + EXTRAS.time + EXTRAS.rush) * 100)).status).toBe(200);
    // 90 minutes and 30 more
    expect(Date.parse(busy[0].end) - Date.parse(busy[0].start)).toBe(120 * 6e4);
    const words = "30 more minutes for a third look, photos in 48 hours";
    expect(events[0].description).toContain(`Extras: ${words}`);
    const total = PRICES.portraits + EXTRAS.time + EXTRAS.rush;
    const due = total - half(total);
    expect(events[0].description).toContain(`Due after the shoot: $${due}`);
    const confirm = String(client.sent.at(-1)!.text);
    expect(confirm).toContain(`Extras: ${words}`);
    expect(confirm).toContain(`The balance, $${due}, is due after the shoot.`);
    expect(String(mail.sent.at(-1)!.text)).toContain(`Due after the shoot: $${due}`);
    const lead = (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!;
    expect(lead.quote).toBe(total);
    // what a new gallery reads to tell this client from an earlier one (lib/proofs/terms.ts)
    expect(lead.events.find((e) => e.kind === "booking")!.total).toBe(total);
  });

  it.each(["portraits", "headshots"] as const)("%s with the backdrop at the client's place: half of the whole, the same figure everywhere", async (slug) => {
    const where = `${slug === "portraits" ? "Your" : "On"} location: a rented studio, Oakland`;
    expect((await open(slug, "backdrop", undefined, where)).status).toBe(200);
    const form = stripeCalls.find((c) => c.url.endsWith("/payment_intents"))!.form;
    const total = PRICES[slug] + EXTRAS.backdrop;
    expect([form.get("amount"), form.get("metadata[extras]"), form.get("metadata[total]")]).toEqual([String(half(total) * 100), "backdrop", String(total)]);
    expect((await pay(slug, half(total) * 100, { where })).status).toBe(200);
    const due = `$${total - half(total)}, plus any travel`;
    expect(events[0].description).toContain("Extras: studio backdrop on location");
    expect(events[0].description).toContain(`Due after the shoot: ${due}.`);
    const confirm = String(client.sent.at(-1)!.text);
    expect(confirm).toContain("Extras: studio backdrop on location");
    expect(confirm).toContain(`The balance, ${due}, is due after the shoot.`);
    expect(confirm).not.toContain("I send the studio address");
    expect(String(mail.sent.at(-1)!.text)).toContain(`Due after the shoot: ${due}.`);
    expect((await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!.quote).toBe(total);
  });

  it.each(["Studio", "Outdoor: Your location"])("never charge the backdrop at %s, whatever the request names", async (where) => {
    await open("portraits", "backdrop", DEPOSITS.portraits, where);
    const form = stripeCalls.find((c) => c.url.endsWith("/payment_intents"))!.form;
    expect(form.get("amount")).toBe(String(DEPOSITS.portraits * 100));
    expect([form.get("metadata[extras]"), form.get("metadata[total]")]).toEqual([null, String(PRICES.portraits)]);
  });

  it("a move keeps the extra half hour, and refuses a time without room for it", async () => {
    await open("portraits", "time");
    await pay("portraits", DEPOSITS.portraits * 100);
    // 10 AM a week on, with something at 12:30: room for the session and the hour after it, not for 30 minutes more
    busy = [{ start: "2026-11-25T20:30:00.000Z", end: "2026-11-25T21:30:00.000Z", id: "x" }];
    expect((await act({ action: "reschedule", start: "2026-11-25T18:00:00.000Z" })).status).toBe(409);
    busy = [];
    const res = await act({ action: "reschedule", start: "2026-11-25T18:00:00.000Z" });
    expect(await res.json()).toMatchObject({ record: { end: "2026-11-25T20:00:00.000Z", long: true } });
  });

  it("a session without the extra moves to that same time", async () => {
    await open("portraits");
    await pay("portraits", DEPOSITS.portraits * 100);
    busy = [{ start: "2026-11-25T20:30:00.000Z", end: "2026-11-25T21:30:00.000Z", id: "x" }];
    expect((await act({ action: "reschedule", start: "2026-11-25T18:00:00.000Z" })).status).toBe(200);
  });
});

describe("digitals with a model test, one visit", () => {
  const TOTAL = TEST_TOGETHER;
  const HALF = TOTAL / 2;
  const made = () => stripeCalls.find((c) => c.url.endsWith("/payment_intents"))?.form;

  it("is $600 with $300 down, the offer as it stands (2026-12-31)", () => expect([TOTAL, HALF]).toEqual([600, 300]));

  it("charges half of the whole", async () => {
    expect(await (await open("digitals", "modeltest")).json()).toMatchObject({ amount: HALF * 100 });
    expect(made()!.get("metadata[extras]")).toBe("modeltest");
  });

  it("books 105 minutes and says the right figures in the mails, on the lead and on the invoice", async () => {
    await open("digitals", "modeltest");
    expect((await pay("digitals", HALF * 100)).status).toBe(200);
    expect(Date.parse(busy[0].end) - Date.parse(busy[0].start)).toBe(105 * 6e4);
    const confirm = String(client.sent.at(-1)!.text);
    expect(confirm).toContain("Extras: model test in the same visit");
    expect(confirm).toContain(`Photos: ${TEST_PHOTOS} retouched photos included.`);
    expect(confirm).toContain(`Deposit paid: $${HALF}.00`);
    expect(confirm).toContain(`The balance, $${TOTAL - HALF}, is due after the shoot.`);
    const lead = (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!;
    expect(lead.events.find((e) => e.kind === "booking")).toMatchObject({ total: TOTAL, photos: TEST_PHOTOS });
    expect(depositOfLead(lead)).toBe(HALF);
    expect(fieldsOf(lead, { kind: "invoice" } as never)).toEqual({
      desc: "Studio digitals and model test",
      amount: String(TOTAL),
      photos: String(TEST_PHOTOS),
      paid: String(HALF),
    });
  });
});

describe("digitals with Portraits, one visit", () => {
  const TOTAL = TOGETHER;
  const HALF = TOTAL / 2;
  const made = () => stripeCalls.find((c) => c.url.endsWith("/payment_intents"))?.form;

  it("is $800 with $400 down, the offer as it stands (2026-12-29)", () => expect([TOTAL, HALF]).toEqual([800, 400]));

  it("charges half of the whole, from the extras the server cleaned and never from the request", async () => {
    const res = await open("digitals", "editorial");
    expect(await res.json()).toMatchObject({ amount: HALF * 100 });
    expect(made()!.get("amount")).toBe(String(HALF * 100));
    expect(made()!.get("metadata[extras]")).toBe("editorial");
  });

  it.each([
    ["digitals", undefined, 0],
    ["digitals", "Editorial", 0],
    ["digitals", "editorial:1", 0],
    ["digitals", "time,rush,second", 0],
    ["portraits", "editorial", 0],
    ["headshots", "time,editorial", EXTRAS.time],
    ["graduation", "second,time,rush,editorial", EXTRAS.second + EXTRAS.time + EXTRAS.rush],
    ["model-test", "editorial", 0],
  ] as const)("%s with %s takes half of itself and $%i of its own extras, no Portraits in it", async (slug, extras, added) => {
    expect((await open(slug, extras)).status).toBe(200);
    expect(made()!.get("amount")).toBe(String(half(PRICES[slug] + added) * 100));
    expect(made()!.get("metadata[extras]") ?? "").not.toContain("editorial");
  });

  it.each([
    ["an earlier booking's quote gives way to this one's", PRICES.digitals, TOTAL],
    ["a quote of his own stays", 500, 500],
  ])("%s", async (_what, quote, now) => {
    await recordLead(ctx.env as never, "qa@example.com", {
      event: { at: "2026-10-01T18:00:00Z", kind: "booking", ref: "earlier", note: "Studio digitals", total: PRICES.digitals },
      name: "Q",
      quote,
    });
    await open("digitals", "editorial");
    await pay("digitals", HALF * 100);
    expect((await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!.quote).toBe(now);
  });

  it("books 135 minutes and says the right figures on the event, the mails, the lead and the refund", async () => {
    await open("digitals", "editorial");
    expect((await pay("digitals", HALF * 100)).status).toBe(200);
    expect(Date.parse(busy[0].end) - Date.parse(busy[0].start)).toBe(135 * 6e4);
    const words = "portraits in the same visit";
    for (const text of [events[0].description, String(mail.sent.at(-1)!.text)]) {
      expect(text).toContain(`Extras: ${words}`);
      expect(text).toContain(`Due after the shoot: $${TOTAL - HALF}`);
      expect(text).not.toContain("NOT SAVED");
    }
    const confirm = String(client.sent.at(-1)!.text);
    expect(confirm).toContain("2 hours 15 minutes");
    expect(confirm).toContain(`Extras: ${words}`);
    expect(confirm).toContain("Photos: 6 digitals, unretouched, and 15 retouched photos included. You can add more from your gallery for $25 each.");
    expect(confirm).toContain(`Deposit paid: $${HALF}.00`);
    expect(confirm).toContain(`The balance, $${TOTAL - HALF}, is due after the shoot.`);
    const lead = (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!;
    expect(lead.quote).toBe(TOTAL);
    expect(lead.events.find((e) => e.kind === "booking")).toMatchObject({ total: TOTAL, photos: 15 });
    expect(depositOfLead(lead)).toBe(HALF);
    expect(termsOf(lead, []).included).toBe(15);
    expect(fieldsOf(lead, { kind: "invoice" } as never)).toEqual({
      desc: "Studio digitals and portraits",
      amount: String(TOTAL),
      photos: "15",
      paid: String(HALF),
    });

    await cancel();
    expect(stripeCalls.find((c) => c.url.endsWith("/refunds"))!.form.get("amount")).toBe(String(HALF * 90));
    expect(String(client.sent.at(-1)!.text)).toContain(`$${share(HALF, 90)} of your $${HALF} deposit is refunded`);
  });

  it("returns 70% between 24 and 48 hours", async () => {
    await open("digitals", "editorial");
    await pay("digitals", HALF * 100);
    const was = Date.now();
    vi.setSystemTime(new Date(Date.parse(WHEN) - 30 * 36e5));
    await cancel();
    vi.setSystemTime(was);
    expect(stripeCalls.find((c) => c.url.endsWith("/refunds"))!.form.get("amount")).toBe(String(HALF * 70));
  });

  it("refuses a time with room for the digitals alone, and moves only to one with room for both", async () => {
    // noon: 45 minutes and the hour after it fit before it, 135 do not
    const noon = (day: string) => [{ start: `${day}T20:00:00.000Z`, end: `${day}T21:00:00.000Z`, id: "x" }];
    busy = noon("2026-11-18");
    expect((await open("digitals", "editorial")).status).toBe(409);
    expect(made()).toBeUndefined();
    busy = [];
    await open("digitals", "editorial");
    await pay("digitals", HALF * 100);
    busy = noon("2026-11-25");
    expect((await act({ action: "reschedule", start: "2026-11-25T18:00:00.000Z" })).status).toBe(409);
    busy = [];
    const res = await act({ action: "reschedule", start: "2026-11-25T18:00:00.000Z" });
    expect(await res.json()).toMatchObject({ record: { end: "2026-11-25T20:15:00.000Z", long: true, deposit: HALF } });
  });

  it("still sells the digitals alone at that time", async () => {
    busy = [{ start: "2026-11-18T20:00:00.000Z", end: "2026-11-18T21:00:00.000Z", id: "x" }];
    expect((await open("digitals")).status).toBe(200);
  });

  it("charges nothing when the booking Worker is older than the site, and gives the time back", async () => {
    const lock = new BookingLock({ storage: new FakeStore() }, { GCAL_OAUTH: OAUTH });
    // The Worker before this extra: it drops what it does not know and answers no length.
    const old = async (r: Request) => {
      const { op, arg } = (await r.json()) as { op: string; arg: { extras?: string } };
      if (op === "hold") delete arg.extras;
      const res = await lock.fetch(new Request(r.url, { method: "POST", body: JSON.stringify({ op, arg }) }));
      const out = (await res.json()) as { minutes?: number };
      if (op === "hold") delete out.minutes;
      return Response.json(out, { status: res.status });
    };
    ctx.env.BOOKING_LOCK = fakeLock({ fetch: old } as never);
    expect((await open("digitals", "editorial")).status).toBe(503);
    expect(made()).toBeUndefined();
    // the hold is gone, and every other booking goes on
    expect((await open("digitals")).status).toBe(200);
  });

  it("charges nothing when the lock does not answer", async () => {
    ctx.env.BOOKING_LOCK = undefined;
    expect((await open("digitals", "editorial")).status).toBe(503);
    expect(made()).toBeUndefined();
  });
});

describe("prices from before 2026-12-30 (Graduation $400, deposits of their own)", () => {
  it.each([
    ["portraits", 409],
    ["graduation", 409],
    ["model-test", 409],
    ["headshots", 200],
    ["digitals", 200],
  ] as const)("a page left open on the old %s figures answers %i and never charges a new one", async (slug, status) => {
    const res = await open(slug, undefined, null);
    expect(res.status).toBe(status);
    const made = stripeCalls.find((c) => c.url.endsWith("/payment_intents"));
    if (status === 409) {
      expect((await res.json()).code).toBe("price");
      expect(made).toBeUndefined();
    } else expect(made!.form.get("amount")).toBe(String(DEPOSITS[slug] * 100));
  });

  it("a figure that is not the server's is refused, whichever way it is off", async () => {
    for (const shown of [1, 250, DEPOSITS.portraits + 50]) expect((await open("portraits", undefined, shown)).status).toBe(409);
    expect(stripeCalls.some((c) => c.url.endsWith("/payment_intents"))).toBe(false);
  });

  it.each(["backdrop", "tether", "time", "rush"])("a page left open from before extras counted, with %s, is told to reload and never charged", async (x) => {
    const where = "Your location: Oakland";
    // the old page said the session's own deposit; one older still said none
    for (const shown of [DEPOSITS.portraits, null]) {
      const res = await open("portraits", x, shown, where);
      expect([res.status, (await res.json()).code]).toEqual([409, "price"]);
    }
    expect(stripeCalls.some((c) => c.url.endsWith("/payment_intents"))).toBe(false);
  });

  it("a deposit started before extras counted and paid after keeps its amount, and the rest stays on the balance", async () => {
    const total = PRICES.portraits + EXTRAS.backdrop;
    expect((await pay("portraits", 30000, { extras: "backdrop", total: String(total), where: "Your location: Oakland" })).status).toBe(200);
    expect(events[0].description).toContain(`Deposit paid on the site: $300 (ref ${PI}).`);
    expect(String(client.sent.at(-1)!.text)).toContain(`The balance, $${total - 300}, plus any travel, is due after the shoot.`);
    await cancel();
    expect(stripeCalls.find((c) => c.url.endsWith("/refunds"))!.form.get("amount")).toBe("27000");
  });

  it.each([
    [90, "2026-11-11T20:00:00Z"],
    [70, "2026-11-17T06:00:00Z"],
  ] as const)("a %i%% refund of a deposit with an extra in it says its cents", async (percent, now) => {
    const usd = half(PRICES.portraits + EXTRAS.time);
    expect((await pay("portraits", usd * 100, { extras: "time", total: String(PRICES.portraits + EXTRAS.time) })).status).toBe(200);
    vi.setSystemTime(new Date(now));
    const out = await (await cancel()).json().finally(() => vi.setSystemTime(new Date("2026-11-11T20:00:00Z")));
    expect(out).toMatchObject({ refunded: true, back: share(usd, percent) });
    expect(stripeCalls.find((c) => c.url.endsWith("/refunds"))!.form.get("amount")).toBe(String(usd * percent));
    const print = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
    expect(String(client.sent.at(-1)!.text)).toContain(`${print(share(usd, percent))} of your $${usd} deposit is refunded to your card`);
    expect(String(client.sent.at(-1)!.text)).toContain(`${print(share(usd, 100 - percent))} is kept`);
    expect(String(mail.sent.at(-1)!.text)).toContain(`Refunded ${print(share(usd, percent))} of the $${usd} deposit`);
  });

  it("a Graduation held at $400 with $200 down books, bills and refunds at that", async () => {
    // the intent of a site from before: no total on it
    expect((await pay("graduation", 20000, { extras: "second" })).status).toBe(200);
    const total = 400 + EXTRAS.second;
    expect(events[0].description).toContain(`Due after the shoot: $${total - 200}`);
    expect(String(client.sent.at(-1)!.text)).toContain(`The balance, $${total - 200}, is due after the shoot.`);
    const lead = (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!;
    expect(lead.quote).toBe(total);
    expect(depositOfLead(lead)).toBe(200);
    await cancel();
    expect(stripeCalls.find((c) => c.url.endsWith("/refunds"))!.form.get("amount")).toBe("18000");
  });

  it("the total on the intent is the one booked, though the price has changed since", async () => {
    await open("portraits", "rush");
    const made = stripeCalls.find((c) => c.url.endsWith("/payment_intents"))!.form;
    expect(made.get("metadata[total]")).toBe(String(PRICES.portraits + EXTRAS.rush));
    await pay("portraits", 25000, { total: "555" });
    const lead = (await leadOf(ctx.env.INBOX as FakeKV, "qa@example.com"))!;
    expect(lead.quote).toBe(555);
    expect(String(client.sent.at(-1)!.text)).toContain("The balance, $305, is due after the shoot.");
  });

  it("a total typed into the request is not read", async () => {
    await start(
      new Request("https://juliangigola.com/api/deposit", {
        method: "POST",
        body: JSON.stringify({ ...body("portraits"), shown: DEPOSITS.portraits, total: 1 }),
      }),
    );
    expect(stripeCalls.find((c) => c.url.endsWith("/payment_intents"))!.form.get("metadata[total]")).toBe(String(PRICES.portraits));
  });
});

describe("what was paid, not today's price", () => {
  it("books a Headshots intent made at the old $100, and returns 90% of $100", async () => {
    expect((await pay("headshots", 10000)).status).toBe(200);
    expect(String(client.sent.at(-1)!.text)).toContain("Deposit paid: $100.00");
    await cancel();
    expect(String(client.sent.at(-1)!.text)).toContain("$90 of your $100 deposit is refunded to your card.");
    expect(await money()).toEqual([
      ["payment", 100],
      ["refund", 90],
    ]);
  });

  it("reads a record from before amounts were stored as $100", () => {
    expect(depositPaid({ intent: PI })).toBe(100);
    expect(depositPaid({ intent: PI, deposit: 200 })).toBe(200);
    expect(depositPaid({})).toBeUndefined();
    expect(clientView({ id: "a", slug: "headshots", session: "Headshots", start: WHEN, end: WHEN, intent: PI } as never)).toMatchObject({
      paid: true,
      deposit: 100,
    });
  });
});

describe("the screens read the same map", () => {
  it("prints each session's /book price on the home rows, and its deposit on the line under Book", () => {
    // the rows show what /book shows (priceLabel): "From" where there is a price, the deposit where the price is quoted after
    expect(Object.fromEntries(BOOK_ROWS.map((r) => [r.slug, r.price]))).toEqual({
      portraits: `$${PRICES.portraits}`,
      headshots: `$${PRICES.headshots}`,
      graduation: `$${PRICES.graduation}`,
      "studio-digitals": `$${PRICES.digitals}`,
    });
    expect(Object.fromEntries(BOOK_ROWS.map((r) => [r.slug, r.dep]))).toEqual({
      portraits: `$${DEPOSITS.portraits}`,
      headshots: `$${DEPOSITS.headshots}`,
      graduation: `$${DEPOSITS.graduation}`,
      "studio-digitals": `$${DEPOSITS.digitals}`,
    });
    // Every paid session's Cal.com slug is one the map knows: "studio-digitals" must never fall through to $100.
    for (const s of Object.values(SESSIONS).filter((x) => x.paid)) expect(DEPOSIT_SESSIONS).toContain(s.cal!.split("/")[1]);
    expect(priceLabel({ ...SESSIONS["studio-digitals"], from: null })).toBe(`$${DEPOSITS.digitals} deposit`);
    expect(priceLabel({ ...SESSIONS.headshots, from: null })).toBe(`$${DEPOSITS.headshots} deposit`);
    expect(depositFor("digitals")).toBe(DEPOSITS.digitals);
  });
});

describe("a cancel between 48 and 24 hours ahead", () => {
  it("returns 70% of what was paid, and Stripe's own refund event is not logged twice", async () => {
    expect((await open("headshots")).status).toBe(200);
    expect((await pay("headshots", 20000)).status).toBe(200);
    vi.setSystemTime(Date.parse(WHEN) - 30 * 36e5);
    const res = await cancel();
    expect(await res.json()).toMatchObject({ refunded: true, back: 140 });
    const refund = stripeCalls.find((c) => c.url.endsWith("/refunds"))!;
    expect(refund.form.get("amount")).toBe("14000");
    expect(String(client.sent.at(-1)!.text)).toContain("$140 of your $200 deposit is refunded to your card and $60 is kept");

    // Stripe then reports the same refund: `charge.refunded`, keyed by the cents refunded so far.
    const raw = JSON.stringify({
      type: "charge.refunded",
      data: {
        object: {
          id: "ch_1",
          payment_intent: PI,
          amount: 20000,
          amount_refunded: 14000,
          receipt_email: "qa@example.com",
          refunds: { data: [{ amount: 14000 }] },
        },
      },
    });
    const at = Math.floor(Date.now() / 1000);
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WHSEC), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${at}.${raw}`)))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    expect(
      (
        await hook(
          new Request("https://juliangigola.com/api/stripe", {
            method: "POST",
            body: raw,
            headers: { "stripe-signature": `t=${at},v1=${sig}` },
          }),
        )
      ).status,
    ).toBe(200);
    vi.setSystemTime(new Date("2026-11-11T20:00:00Z"));
    expect(await money()).toEqual([
      ["payment", 200],
      ["refund", 140],
    ]);
  });
});
