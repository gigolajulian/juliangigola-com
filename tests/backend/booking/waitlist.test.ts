import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, FakeStore, fakeLock, LEADS_KEY, TEST_ACCESS as KEY, GOOGLE_OAUTH as OAUTH } from "../fakes";
import { forgetToken } from "@/lib/google";
import { lockOp } from "@/lib/lock/client";
import { BookingLock } from "@/worker/booking-lock";
import { bookingToken } from "@/lib/booking/manage-link";
import {
  WAITLIST_SEND,
  WAIT_DAYS,
  WAIT_MAX,
  addWait,
  claimWaits,
  parseWait,
  personOf,
  sendWaitlist,
  waitMail,
} from "@/lib/booking/waitlist";

// Pinned clock, as manage-booking.test.ts.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-11T20:00:00Z"));

/* "Tell me when a date opens" (`lib/booking/waitlist.ts`, POST /api/waitlist): what is accepted, one entry per address
   and session, expiry, a cancel readying exactly the entries it frees, and sending shipping off. No test sends real mail:
   the mailer is a FakeEmail. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { POST: join, GET: leave } = await import("@/app/api/waitlist/route");
const { POST: change } = await import("@/app/api/booking/[id]/route");
const { bookDeposit } = await import("@/lib/booking/deposit");

const SECRET = "booking-secret-for-tests";
const DAY = 864e5;
/** A Wednesday 10 AM Pacific at least `days` out. */
const wednesday = (days: number) => {
  const d = new Date(Date.now() + days * DAY);
  d.setUTCDate(d.getUTCDate() + ((3 - d.getUTCDay() + 7) % 7));
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 18)).toISOString();
};

let store: FakeStore;
let client: FakeEmail;
let busy: { start: string; end: string; id: string }[];
beforeEach(() => {
  forgetToken();
  busy = [];
  store = new FakeStore();
  client = new FakeEmail();
  ctx.env = {
    GCAL_OAUTH: OAUTH,
    BOOKING_SECRET: SECRET,
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: store }, { GCAL_OAUTH: OAUTH })),
    TEST_ACCESS: KEY,
    INBOX: new FakeKV(),
    LEADS_KEY,
    CLIENT_EMAIL: client,
    EMAIL: new FakeEmail(),
    STRIPE_SECRET_KEY: "sk_test_x",
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    const method = init?.method ?? "GET";
    const body = init?.body && !url.startsWith("https://api.stripe.com") ? JSON.parse(String(init.body)) : undefined;
    if (url.includes("/events?q=")) return Response.json({ items: [] });
    if (url.includes("/freeBusy")) return Response.json({ calendars: { primary: { busy } } });
    const ev = /\/events\/([^?]+)/.exec(url)?.[1];
    if (method === "POST" && url.includes("/events")) {
      busy.push({ start: body.start.dateTime, end: body.end.dateTime, id: `ev${busy.length}` });
      return Response.json({ id: busy.at(-1)!.id });
    }
    if (method === "DELETE" && ev) {
      busy = busy.filter((x) => x.id !== ev);
      return new Response(null, { status: 204 });
    }
    if (url.startsWith("https://api.stripe.com")) return Response.json({ id: "x", status: "succeeded" });
    return Response.json({}, { status: 404 });
  });
});

const env = () => ctx.env as Parameters<typeof lockOp>[0] & Parameters<typeof sendWaitlist>[0];
const signup = (body: unknown) =>
  join(new Request("https://juliangigola.com/api/waitlist", { method: "POST", body: JSON.stringify(body) }));
const list = () => (store.data.get("wl") ?? {}) as Record<string, { email: string; ready?: number; noted?: number }>;

describe("what is accepted", () => {
  it("takes an address and a paid session, with or without a month", () => {
    expect(parseWait({ email: " a@b.co ", slug: "portraits" })).toEqual({ ok: true, email: "a@b.co", slug: "portraits" });
    expect(parseWait({ email: "a@b.co", slug: "portraits", month: "2027-01" })).toMatchObject({ ok: true, month: "2027-01" });
    expect(parseWait({ email: "a@b.co", slug: "portraits", month: "2026-11" })).toMatchObject({ ok: true, month: "2026-11" });
  });

  it("refuses a bad address, a free call, an unknown session and a month that has passed or is malformed", () => {
    for (const bad of [
      { email: "nope", slug: "portraits" },
      { email: "", slug: "portraits" },
      { email: `${"a".repeat(200)}@b.co`, slug: "portraits" },
      { email: "a@b.co", slug: "consultation" },
      { email: "a@b.co", slug: "constructor" },
      { email: "a@b.co" },
      { email: "a@b.co", slug: "portraits", month: "2026-10" },
      { email: "a@b.co", slug: "portraits", month: "2027-13" },
      { email: "a@b.co", slug: "portraits", month: "January" },
      { email: 5, slug: "portraits" },
    ])
      expect(parseWait(bad).ok, JSON.stringify(bad)).toBe(false);
  });

  it("answers 400 for a refusal and 200 { ok } otherwise, the same for a repeat", async () => {
    expect((await signup({ email: "nope", slug: "portraits" })).status).toBe(400);
    expect((await signup("{}")).status).toBe(400);
    for (let i = 0; i < 2; i++) {
      const res = await signup({ email: "a@b.co", slug: "portraits" });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(Object.keys(list())).toHaveLength(1);
  });

  it("is rate limited per address and per address typed in", async () => {
    ctx.env.PUBLIC_WRITE_LIMIT = { limit: async () => ({ success: false }) };
    expect((await signup({ email: "a@b.co", slug: "portraits" })).status).toBe(429);
    const keys: string[] = [];
    ctx.env.PUBLIC_WRITE_LIMIT = { limit: async ({ key }: { key: string }) => ({ success: (keys.push(key), !key.includes(":t:")) }) };
    expect((await signup({ email: "a@b.co", slug: "portraits" })).status).toBe(429);
    expect(keys.some((k) => k.startsWith("waitlist:t:"))).toBe(true);
    expect(Object.keys(list())).toHaveLength(0);
  });
});

describe("the list", () => {
  it("keeps one entry per address and session: dots and plus tags are one Gmail, a second session is another entry", async () => {
    await signup({ email: "ana.b@gmail.com", slug: "portraits" });
    await signup({ email: "anab+x@gmail.com", slug: "portraits", month: "2027-01" });
    expect(Object.keys(list())).toHaveLength(1);
    expect(Object.values(list())[0]).toMatchObject({ email: "anab+x@gmail.com", month: "2027-01" });
    await signup({ email: "anab@gmail.com", slug: "headshots" });
    expect(Object.keys(list())).toHaveLength(2);
  });

  it("lapses after the expiry and keeps no more than the cap", async () => {
    const t0 = Date.now();
    await addWait(store, { email: "a@b.co", slug: "portraits" }, t0);
    expect((await claimWaits(store, false, t0)).entries).toHaveLength(0);
    // Expired entries are dropped on the next write.
    await addWait(store, { email: "c@d.co", slug: "portraits" }, t0 + (WAIT_DAYS + 1) * DAY);
    expect(Object.values(list()).map((w) => w.email)).toEqual(["c@d.co"]);
    for (let i = 1; i < WAIT_MAX; i++) await addWait(store, { email: `p${i}@d.co`, slug: "portraits" }, t0 + (WAIT_DAYS + 1) * DAY);
    expect(Object.keys(list())).toHaveLength(WAIT_MAX);
    expect(await addWait(store, { email: "full@d.co", slug: "portraits" }, t0 + (WAIT_DAYS + 1) * DAY)).toEqual({ ok: false });
    // A person already on it can still change their month at the cap.
    expect(await addWait(store, { email: "c@d.co", slug: "portraits", month: "2027-02" }, t0 + (WAIT_DAYS + 1) * DAY)).toEqual({
      ok: true,
    });
  });
});

/** A paid portraits session through the webhook; its id and cancel token from the client's mail. */
async function paid(start: string) {
  const meta = { kind: "deposit", slug: "portraits", start, timeZone: "America/Los_Angeles", name: "QA Test", email: "qa@example.com" };
  expect(await bookDeposit(ctx.env as never, "pi_TEST1234567890", meta)).toBe("booked");
  const link = String(client.sent.at(-1)!.text).match(/\/booking\/(\w+)\?t=([\w.-]+)&do=cancel/)!;
  return { id: link[1], t: link[2] };
}
const cancel = (id: string, t: string) =>
  change(new Request(`https://juliangigola.com/api/booking/${id}`, { method: "POST", body: JSON.stringify({ t, action: "cancel" }) }), {
    params: Promise.resolve({ id }),
  });

describe("a cancel", () => {
  it("ships with sending off", () => {
    expect(WAITLIST_SEND).toBe(false);
  });

  it("readies each waiting entry for that session once, mails nobody while sending is off, and keeps them", async () => {
    const start = wednesday(40);
    const month = start.slice(0, 7);
    await signup({ email: "any@b.co", slug: "portraits" });
    await signup({ email: "this@b.co", slug: "portraits", month });
    await signup({ email: "other-month@b.co", slug: "portraits", month: "2030-01" });
    await signup({ email: "other-session@b.co", slug: "headshots" });
    const { id, t } = await paid(start);
    const mailed = client.sent.length;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    expect((await cancel(id, t)).status).toBe(200);

    const ready = Object.values(list()).filter((w) => w.ready);
    expect(ready.map((w) => w.email).sort()).toEqual(["any@b.co", "this@b.co"]);
    // One would-be notice each, logged once, and not mailed.
    expect(log.mock.calls.filter((c) => c[0] === "waitlist would mail (send off)")).toHaveLength(2);
    expect(Object.values(list()).filter((w) => w.noted)).toHaveLength(2);
    expect(client.sent.slice(mailed).every((m) => String(m.subject).startsWith("Canceled"))).toBe(true);
    expect(Object.keys(list())).toHaveLength(4);

    // The next run does not log them again.
    expect(await sendWaitlist(env())).toEqual({ sent: 0, would: 0 });
    log.mockRestore();
  });

  it("with sending on: one email per ready entry, from book@, with the off link, then the entry is gone; a second run mails nobody", async () => {
    const start = wednesday(40);
    await signup({ email: "any@b.co", slug: "portraits" });
    await signup({ email: "other-session@b.co", slug: "headshots" });
    const { id, t } = await paid(start);
    await cancel(id, t);
    const before = client.sent.length;

    expect(await sendWaitlist(env(), true)).toEqual({ sent: 1, would: 0 });
    expect(await sendWaitlist(env(), true)).toEqual({ sent: 0, would: 0 });
    const mails = client.sent.slice(before);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: "any@b.co", from: { email: "book@juliangigola.com" }, subject: "A time opened up: Portraits" });
    expect(String(mails[0].text)).toContain("https://juliangigola.com/api/waitlist?p=");
    expect(Object.values(list()).map((w) => w.email)).toEqual(["other-session@b.co"]);
  });

  it("with sending on and the mail failing: the entry stays for the next run", async () => {
    await signup({ email: "any@b.co", slug: "portraits" });
    const { id, t } = await paid(wednesday(40));
    await cancel(id, t);
    client.broken = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendWaitlist(env(), true)).toEqual({ sent: 0, would: 0 });
    err.mockRestore();
    expect(Object.keys(list())).toHaveLength(1);
  });
});

describe("the email", () => {
  it("is short, first person, with no dash or exclamation mark, and names a month when asked", () => {
    const { subject, text } = waitMail({ slug: "portraits", month: "2027-01" }, "https://juliangigola.com/api/waitlist?p=x&t=y");
    expect(subject).toBe("A time opened up: Portraits");
    expect(text).toContain("in January");
    expect(text).toContain("This is the only email I'll send about it.");
    expect(text).toContain("If you didn't ask, ignore this, or use this link and I'll never write again: ");
    expect(subject + text).not.toMatch(/[!\u2014]/);
    expect(waitMail({ slug: "portraits" }).text).not.toContain("never write again");
  });
});

describe("taking an address off", () => {
  it("removes every entry of that person with a good link, and refuses a wrong or expired one", async () => {
    await signup({ email: "a@b.co", slug: "portraits" });
    await signup({ email: "a@b.co", slug: "headshots" });
    await signup({ email: "z@b.co", slug: "portraits" });
    const p = await personOf("a@b.co");
    const off = (t: string, who = p) => leave(new Request(`https://juliangigola.com/api/waitlist?p=${who}&t=${t}`));
    expect((await off("1.x")).status).toBe(401);
    expect((await off(await bookingToken("other", `wl:${p}`, Date.now() + DAY))).status).toBe(401);
    expect((await off(await bookingToken(SECRET, `wl:${p}`, Date.now() - 1000))).status).toBe(401);
    expect((await off(await bookingToken(SECRET, `wl:${p}`, Date.now() + DAY), "z".repeat(32))).status).toBe(401);
    expect(Object.keys(list())).toHaveLength(3);
    expect((await off(await bookingToken(SECRET, `wl:${p}`, Date.now() + DAY))).status).toBe(200);
    expect(Object.values(list()).map((w) => w.email)).toEqual(["z@b.co"]);
  });

  it("is in what the site holds about an address", async () => {
    await signup({ email: "a@b.co", slug: "portraits", month: "2027-01" });
    const { entries } = await lockOp(env(), "waitFor", "A@b.co");
    expect(entries).toEqual([
      {
        slug: "portraits",
        month: "2027-01",
        askedAt: "2026-11-11T20:00:00.000Z",
        lapsesAt: new Date(Date.now() + WAIT_DAYS * DAY).toISOString(),
      },
    ]);
    expect((await lockOp(env(), "waitFor", "none@b.co")).entries).toEqual([]);
  });
});
