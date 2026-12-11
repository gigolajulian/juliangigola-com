import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, FakeStore, fakeLock, LEADS_KEY, refusesTargets, reply, GOOGLE_OAUTH as OAUTH } from "../fakes";
import { forgetToken } from "@/lib/google";
import { BookingLock } from "@/worker/booking-lock";

// Pinned clock: weekday hours, DST and the 48h refund window must not depend on the day the suite runs.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-11T20:00:00Z")); // a Wednesday, noon in San Jose

/* The $100 deposit (`lib/booking/deposit.ts`): the intent is created only for an
   open time at a fixed amount, Stripe's signed webhook books through the
   lock or refunds, a second delivery does nothing, and the status read carries no
   personal data. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const { POST: start } = await import("@/app/api/deposit/route");
const { GET: status, PUT: putRefs } = await import("@/app/api/deposit/[id]/route");
const { POST: hook } = await import("@/app/api/stripe/route");

const WHSEC = "whsec_test";
const PI = "pi_TEST1234567890";
// Wednesday 10 AM Pacific, a week out: inside Julian's hours.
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
  amount: 1,
};

type Call = { url: string; init?: RequestInit };
let calls: Call[];
let open: boolean;
let insertOk: boolean;
let refundOk: boolean;
let allowed: boolean;
type Mail = { subject: string; text: string; replyTo?: string };
let mails: Mail[];
type ClientMail = {
  to: { email: string; name: string };
  from: { email: string };
  replyTo: string;
  subject: string;
  html: string;
  text: string;
};
let sent: ClientMail[];
/** The intent as Stripe holds it: the webhook writes its outcome here. */
let intent: { status?: string; amount: number; currency: string; metadata: Record<string, string> };

beforeEach(() => {
  forgetToken();
  calls = [];
  open = true;
  insertOk = true;
  refundOk = true;
  intent = { amount: 10000, currency: "usd", metadata: { kind: "deposit" } };
  mails = [];
  sent = [];
  allowed = true;
  ctx.env = {
    INBOX: new FakeKV(),
    LEADS_KEY,
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: allowed }) },
    DOWNLOAD_LIMIT: { limit: async () => ({ success: allowed }) },
    STRIPE_SECRET_KEY: "sk_test_x",
    STRIPE_WEBHOOK_SECRET: WHSEC,
    EMAIL: { send: async (m: Mail) => void mails.push(m) },
    CLIENT_EMAIL: { send: async (m: ClientMail) => void sent.push(m) },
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
    if (url.includes("/events")) return insertOk ? reply({ id: "ev1" }) : reply({ error: {} }, 500);
    if (url.endsWith(`/payment_intents/${PI}?expand[]=latest_charge`))
      return reply({ id: PI, ...intent, latest_charge: { payment_method_details: { card: { brand: "visa", last4: "4242" } } } });
    if (url.endsWith("/payment_intents")) return reply({ id: PI, client_secret: `${PI}_secret_x` });
    if (url.endsWith(`/payment_intents/${PI}`)) {
      if (init?.method === "POST") for (const [k, v] of new URLSearchParams(String(init.body))) intent.metadata[k.slice(9, -1)] = v;
      return reply({ id: PI, ...intent });
    }
    if (url.endsWith("/refunds")) return refundOk ? reply({ id: "re_1" }) : reply({ error: {} }, 500);
    throw new Error(`unexpected fetch ${url}`);
  });
});

const kv = () => ctx.env.INBOX as FakeKV;
/** The calendar event the lock inserts. */
const inserted = (c: Call) => c.init?.method === "POST" && /\/calendars\/primary\/events\?/.test(c.url);
const post = (body: unknown) => start(new Request("https://juliangigola.com/api/deposit", { method: "POST", body: JSON.stringify(body) }));
const read = (id: string) => status(new Request(`https://juliangigola.com/api/deposit/${id}`), { params: Promise.resolve({ id }) });

async function signed(body: string, at = Math.floor(Date.now() / 1000), secret = WHSEC) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${at}.${body}`));
  return `t=${at},v1=${[...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
const paid = (
  metadata: Record<string, string> = {
    kind: "deposit",
    slug: "portraits",
    start: START,
    timeZone: "America/Los_Angeles",
    name: "QA Test",
    email: "qa@example.com",
    where: "Studio",
  },
  amount = 10000,
) => JSON.stringify({ type: "payment_intent.succeeded", data: { object: { id: PI, amount, currency: "usd", metadata } } });
const deliver = async (body: string, sig?: string) =>
  hook(
    new Request("https://juliangigola.com/api/stripe", {
      method: "POST",
      body,
      headers: { "stripe-signature": sig ?? (await signed(body)) },
    }),
  );

describe("POST /api/deposit", () => {
  it("limits per target: many addresses starting deposits for one email meet one limit", async () => {
    const lim = refusesTargets();
    ctx.env.PUBLIC_WRITE_LIMIT = lim;
    expect((await post(BODY)).status).toBe(429);
    expect(lim.keys.some((k) => k.startsWith("deposit:t:"))).toBe(true);
    expect(calls).toEqual([]);
  });

  it("is off while the Stripe key is unset", async () => {
    delete ctx.env.STRIPE_SECRET_KEY;
    expect((await post(BODY)).status).toBe(503);
  });

  it("answers 429 past the rate limit, before asking the calendar or Stripe", async () => {
    allowed = false;
    expect((await post(BODY)).status).toBe(429);
    expect(calls).toEqual([]);
  });

  it("refuses a session that takes no deposit, a past time and a bad email", async () => {
    expect((await post({ ...BODY, slug: "music-call" })).status).toBe(400);
    expect((await post({ ...BODY, start: "2020-01-01T00:00:00Z" })).status).toBe(400);
    expect((await post({ ...BODY, email: "nope" })).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("answers 409 when the time is gone, without creating an intent", async () => {
    open = false;
    const res = await post(BODY);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That time was just taken. Pick another.", code: "taken" });
    expect(calls.some((c) => c.url.includes("stripe"))).toBe(false);
  });

  it("creates the session's intent whatever amount was sent, with the booking in its metadata", async () => {
    const res = await post(BODY);
    expect(await res.json()).toEqual({ clientSecret: `${PI}_secret_x`, intentId: PI, amount: 25000, currency: "usd" });
    const form = new URLSearchParams(String(calls.find((c) => c.url.endsWith("/payment_intents"))!.init!.body));
    expect(form.get("amount")).toBe("25000");
    expect(form.getAll("payment_method_types[]")).toEqual(["card"]);
    expect(form.get("metadata[slug]")).toBe("portraits");
    expect(form.get("metadata[start]")).toBe(START);
    expect(form.get("metadata[amount]")).toBeNull();
    expect(form.get("metadata[kind]")).toBe("deposit");
    expect(form.get("metadata[engine]")).toBeNull();
    expect(kv().puts).toEqual([]);
  });
});

describe("POST /api/stripe", () => {
  it("refuses everything while a secret is unset", async () => {
    delete ctx.env.STRIPE_WEBHOOK_SECRET;
    expect((await deliver(paid())).status).toBe(503);
  });

  it("refuses a wrong, missing or old signature", async () => {
    const body = paid();
    expect((await deliver(body, await signed(body, undefined, "whsec_other"))).status).toBe(401);
    expect((await deliver(body, "nothing")).status).toBe(401);
    expect((await deliver(body, await signed(body, Math.floor(Date.now() / 1000) - 600))).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("keeps the booking when KV refuses the outcome write", async () => {
    const store = kv();
    const put = store.put.bind(store);
    let n = 0;
    store.put = async (k, v, o) => {
      if (k === `deposit:${PI}` && n++ > 0) throw new Error("KV PUT failed: 429 Too Many Requests");
      return put(k, v, o);
    };
    expect((await deliver(paid())).status).toBe(200);
    expect(calls.some((c) => c.url.endsWith("/refunds"))).toBe(false);
    expect(intent.metadata.outcome).toBe("booked");
    expect(mails.map((m) => m.subject)).toEqual([expect.stringMatching(/^Deposit paid:/)]);
  });

  it("ignores other events", async () => {
    expect((await deliver(JSON.stringify({ type: "payment_intent.created", data: { object: { id: PI } } }))).status).toBe(200);
    expect(calls).toEqual([]);
  });

  it("leaves every other payment on the account alone", async () => {
    // A $100 charge made elsewhere, an invoice: no deposit tag.
    for (const body of [paid({}), paid({ slug: "portraits", start: START })]) {
      expect((await deliver(body)).status).toBe(200);
    }
    expect(calls).toEqual([]);
    expect(kv().puts).toEqual([]);
  });

  it("books a deposit paid at a price changed since the card opened, never logging it as a plain payment", async () => {
    expect((await deliver(paid(undefined, 30000))).status).toBe(200);
    expect(calls.filter(inserted)).toHaveLength(1);
    expect(kv().json(`deposit:${PI}`)).toMatchObject({ status: "booked" });
  });

  it("books through the lock on payment, once, however often Stripe delivers", async () => {
    expect((await deliver(paid())).status).toBe(200);
    expect((await deliver(paid())).status).toBe(200);
    expect(calls.filter(inserted)).toHaveLength(1);
    expect(kv().json(`deposit:${PI}`)).toMatchObject({ status: "booked", booking: { uid: expect.any(String), start: START } });
  });

  it("refunds when the time went while they paid", async () => {
    open = false;
    await deliver(paid());
    const refund = calls.find((c) => c.url.endsWith("/refunds"))!;
    expect(new URLSearchParams(String(refund.init!.body)).get("payment_intent")).toBe(PI);
    expect((refund.init!.headers as Record<string, string>)["Idempotency-Key"]).toBe(`refund-${PI}`);
    expect(kv().json(`deposit:${PI}`).status).toBe("refunded");
  });

  it("refunds when the calendar refuses the booking", async () => {
    insertOk = false;
    await deliver(paid());
    expect(kv().json(`deposit:${PI}`).status).toBe("refunded");
  });

  it("tells the Inbox when even the refund fails", async () => {
    insertOk = false;
    refundOk = false;
    await deliver(paid());
    expect(kv().json(`deposit:${PI}`).status).toBe("failed");
    const row = kv().puts.find((k) => k.startsWith("msg:"))!;
    expect(await kv().row(row)).toMatchObject({ type: "booking", email: "qa@example.com" });
    expect(String(kv().data.get(row)!.value)).not.toContain("qa@example.com");
  });

  it("still marks the deposit failed and mails hello@ without LEADS_KEY, and writes no plain row", async () => {
    delete ctx.env.LEADS_KEY;
    insertOk = false;
    refundOk = false;
    await deliver(paid());
    expect(kv().json(`deposit:${PI}`).status).toBe("failed");
    expect(kv().puts.filter((k) => k.startsWith("msg:"))).toEqual([]);
    expect(mails.length).toBeGreaterThan(0);
  });
});

describe("the client's confirmation", () => {
  it("mails the client once the time is booked, with the deposit receipt", async () => {
    await deliver(paid());
    expect(sent).toHaveLength(1);
    const [m] = sent;
    expect(m.to).toEqual({ email: "qa@example.com", name: "QA Test" });
    expect(m.from.email).toBe("book@juliangigola.com");
    expect(m.replyTo).toBe("hello@juliangigola.com");
    expect(m.subject).toMatch(/^Booked: Portraits, \w{3}, \w{3} \d+, .+ to .+ P[DS]T$/);
    for (const part of [m.html, m.text]) {
      expect(part).toContain("Deposit paid");
      expect(part).toContain("Visa ending 4242");
      expect(part).toMatch(/https:\/\/juliangigola\.com\/booking\/[^?"\s]+\?t=[^&"\s]+&(amp;)?do=reschedule/);
      expect(part).toMatch(/https:\/\/juliangigola\.com\/booking\/[^?"\s]+\?t=[^&"\s]+&(amp;)?do=cancel/);
      expect(part).toContain("Thanks, QA.");
      expect(part).toContain("90% back"); // a paid booking carries the fee: never "a full refund"
      expect(part).not.toContain("full refund");
    }
    expect(m.html).not.toMatch(/—/);
  });

  it("mails the client nothing when the deposit is refunded", async () => {
    open = false;
    await deliver(paid());
    expect(sent).toEqual([]);
  });

  it("sends the client's mail with linked logos when the inline ones are refused", async () => {
    const tries: { html: string; attachments?: unknown[] }[] = [];
    ctx.env.CLIENT_EMAIL = {
      send: async (m: { html: string; attachments?: unknown[] }) => {
        tries.push(m);
        if (m.attachments) throw new Error("bad shape");
      },
    };
    expect((await deliver(paid())).status).toBe(200);
    expect(tries).toHaveLength(2);
    expect(tries[1].html).toContain('src="https://juliangigola.com/email-name-w.png"');
    expect(tries[1].html).toContain('src="https://juliangigola.com/email-name-ink.png"');
    expect(tries[1].html).not.toContain("cid:");
  });

  it("keeps the booking when the client's mail fails, and escapes what they typed", async () => {
    ctx.env.CLIENT_EMAIL = {
      send: async () => {
        throw new Error("quota");
      },
    };
    expect((await deliver(paid())).status).toBe(200);
    expect(kv().json(`deposit:${PI}`).status).toBe("booked");
    const { confirmMail } = await import("@/lib/booking/confirm");
    const { html, attachments } = confirmMail({
      name: "<b>x</b>",
      email: "x@example.com",
      session: "Portraits",
      start: START,
      where: "<script>",
      uid: "u",
      manage: null,
    });
    // The name rides inline: a remote logo showed broken in Gmail.
    for (const { contentId } of attachments) expect(html).toContain(`src="cid:${contentId}"`);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>x</b>");
    expect(
      confirmMail({ name: "A", email: "a@example.com", session: "Graduation photos", start: START, uid: "u", manage: null }).text,
    ).toContain("Your graduation session is booked.");
    // The length, in the card's words.
    const end = (m: number) => new Date(+new Date(START) + m * 60000).toISOString();
    expect(
      confirmMail({ name: "A", email: "a@example.com", session: "Portraits", start: START, end: end(60), uid: "u", manage: null }).text,
    ).toMatch(/^When: .+, 60 minutes$/m);
    expect(
      confirmMail({ name: "A", email: "a@example.com", session: "Portraits", start: START, end: end(120), uid: "u", manage: null }).text,
    ).toMatch(/, 2 hours$/m);
  });

  it("reads the time in Pacific with no city", async () => {
    const { timeRange } = await import("@/lib/booking/confirm");
    expect(timeRange("2026-10-21T23:00:00Z", "2026-10-22T00:00:00Z")).toBe("Wed, Oct 21, 4:00 to 5:00 PM PDT");
    expect(timeRange("2026-12-02T18:30:00Z")).toBe("Wed, Dec 2, 10:30 AM PST");
  });
});

describe("telling Julian", () => {
  const LINK = `https://dashboard.stripe.com/test/payments/${PI}`;

  it("mails hello@ when a deposit books, and puts the intent on the calendar event", async () => {
    await deliver(paid());
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toMatch(/^Deposit paid: Portraits, .+, QA Test, \$100$/);
    expect(mails[0].text).toContain(LINK);
    expect(mails[0].replyTo).toBe("hello@juliangigola.com");
    expect(mails[0].text).toMatch(/^Reply to QA:\nmailto:qa@example\.com\?subject=/);
    const event = JSON.parse(String(calls.find(inserted)!.init!.body));
    expect(event.description).toContain(PI);
  });

  it("mails a refund, and a deposit stuck paid", async () => {
    open = false;
    await deliver(paid());
    expect(mails.map((m) => m.subject.split(":")[0])).toEqual(["Deposit refunded"]);
    ctx.env.INBOX = new FakeKV();
    refundOk = false;
    await deliver(paid());
    expect(mails[1].subject).toMatch(/^Deposit paid, not booked, not refunded: /);
  });

  it("mails hello@ once when a retry finds a deposit stuck at booking", async () => {
    // A Worker cut off after "booking" was written: the record stays.
    const at = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    await kv().put(`deposit:${PI}`, JSON.stringify({ status: "booking", at }));
    expect((await deliver(paid())).status).toBe(200);
    expect(mails.map((m) => m.subject)).toEqual([
      expect.stringMatching(/^Deposit stuck: check Stripe and the calendar: Portraits, .+, QA Test, \$100$/),
    ]);
    expect(mails[0].text).toContain(LINK);
    expect(kv().json(`deposit:${PI}`)).toMatchObject({ status: "booking", warned: true });
    expect(calls.some(inserted)).toBe(false);
    expect((await deliver(paid())).status).toBe(200);
    expect(mails).toHaveLength(1);
  });

  it("finishes as booked when the Worker stopped after the lock booked, and sends the client's confirmation", async () => {
    await deliver(paid());
    // The record as a Worker cut off right after the lock booked would leave it.
    await kv().put(`deposit:${PI}`, JSON.stringify({ status: "booking", at: new Date(Date.now() - 3 * 60 * 1000).toISOString() }));
    mails.length = 0;
    sent.length = 0;
    expect((await deliver(paid())).status).toBe(200);
    expect(kv().json(`deposit:${PI}`).status).toBe("booked");
    expect(mails.map((m) => m.subject)).not.toContainEqual(expect.stringMatching(/^Deposit stuck/));
    expect(sent).toHaveLength(1);
    expect(calls.filter(inserted)).toHaveLength(1);
  });

  it("says nothing while a booking is under two minutes old, and asks Stripe to come back", async () => {
    await kv().put(`deposit:${PI}`, JSON.stringify({ status: "booking", at: new Date().toISOString() }));
    expect((await deliver(paid())).status).toBe(503);
    expect(mails).toHaveLength(0);
  });

  it("keeps the booking when the mail fails", async () => {
    ctx.env.EMAIL = {
      send: async () => {
        throw new Error("quota");
      },
    };
    expect((await deliver(paid())).status).toBe(200);
    expect(kv().json(`deposit:${PI}`).status).toBe("booked");
  });
});

describe("GET /api/deposit/<id>", () => {
  it("answers 404 to anything that is not an intent id", async () => {
    expect((await read("../INBOX")).status).toBe(404);
  });

  it("is pending until the webhook has run, and while it runs", async () => {
    expect(await (await read(PI)).json()).toEqual({ status: "pending" });
    await kv().put(`deposit:${PI}`, JSON.stringify({ status: "booking", at: "" }));
    expect(await (await read(PI)).json()).toEqual({ status: "pending" });
  });

  it("reads the outcome from Stripe, not KV, so another location sees it at once", async () => {
    await deliver(paid());
    ctx.env.INBOX = new FakeKV();
    expect((await (await read(PI)).json()).status).toBe("booked");
  });

  it("answers 404 to an intent that is not a deposit, or that Stripe does not have", async () => {
    intent.metadata = {};
    expect((await read(PI)).status).toBe(404);
    vi.stubGlobal("fetch", async () => reply({ error: { code: "resource_missing" } }, 404));
    expect((await read("pi_MADEUP12345678")).status).toBe(404);
  });

  it("keeps the booking when the copy to Stripe fails", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      url.endsWith(`/payment_intents/${PI}`) ? reply({ error: {} }, 500) : real(url, init),
    );
    await deliver(paid());
    expect(kv().json(`deposit:${PI}`).status).toBe("booked");
    expect(calls.some((c) => c.url.endsWith("/refunds"))).toBe(false);
  });

  it("reports the booking without who made it", async () => {
    await deliver(paid());
    const out = await (await read(PI)).json();
    expect(out).toEqual({ status: "booked", booking: { uid: expect.any(String), start: START } });
  });
});

describe("references with a deposit", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const send = (form: FormData, id = PI) =>
    putRefs(new Request(`https://juliangigola.com/api/deposit/${id}`, { method: "PUT", body: form }), { params: Promise.resolve({ id }) });
  const refs = () => {
    const f = new FormData();
    f.append("refs", new File([JPEG], "mood.jpg", { type: "image/jpeg" }));
    f.append("refs", new File(["<svg/>"], "x.svg", { type: "image/svg+xml" }));
    f.append("picks", "/work/sago/01.jpg\nhttps://evil.example/x.jpg");
    return f;
  };

  it("keeps the pictures beside the intent and attaches them to the Deposit paid mail", async () => {
    expect(await (await send(refs())).json()).toEqual({ files: 1, picks: 1 });
    await deliver(paid());
    expect(mails[0].subject).toMatch(/^Deposit paid: /);
    const m = mails[0] as Mail & { attachments?: { filename: string; type: string }[] };
    expect(m.attachments?.map((a) => [a.filename, a.type])).toEqual([["mood.jpg", "image/jpeg"]]);
    expect(m.text).toContain("https://juliangigola.com/work/sago/01.jpg");
    expect(m.text).not.toContain("evil.example");
  });

  it("sends the mail again without the images when the send with them fails", async () => {
    await send(refs());
    ctx.env.EMAIL = {
      send: async (m: Mail & { attachments?: unknown[] }) => {
        if (m.attachments) throw new Error("too big");
        mails.push(m);
      },
    };
    await deliver(paid());
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toMatch(/^Deposit paid: /);
    expect(mails[0].text).toContain("too large to attach");
  });

  it("refuses a settled or unknown deposit, and the mail goes without", async () => {
    intent.metadata.outcome = "booked";
    expect((await send(refs())).status).toBe(404);
    expect((await send(refs(), "../INBOX")).status).toBe(404);
    expect(kv().puts.filter((k) => k.startsWith("dref:"))).toEqual([]);
  });
});

// Last in the file: it moves the clock, and a test after it would inherit the shift.
describe("the notice rule", () => {
  it("counts the 48 hour notice from when the card was opened, not from the webhook", async () => {
    // The webhook lands 3 minutes past the 48 hour line; the card was opened 5 minutes before that.
    const now = Date.parse(START) - 48 * 3600e3 + 3 * 6e4;
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      const body = JSON.stringify({ ...JSON.parse(paid()), data: { object: { ...JSON.parse(paid()).data.object, created: Math.floor((now - 5 * 6e4) / 1000) } } });
      expect((await deliver(body)).status).toBe(200);
      expect(calls.filter(inserted)).toHaveLength(1);
      expect(calls.some((c) => c.url.endsWith("/refunds"))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
