import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeStore, fakeLock } from "../fakes";
import { dueReminders, findBooking, saveBooking, type BookingRecord } from "@/lib/booking/engine";
import { BookingLock } from "@/worker/booking-lock";
import { remind } from "@/worker/index";
import { MINIS, type Mini } from "@/lib/booking/minis";

// Pinned clock: weekday hours, DST and the 48h refund window must not depend on the day the suite runs.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-11T20:00:00Z")); // a Wednesday, noon in San Jose

/* The hourly cron in the lock Worker (`worker/index.ts`): a reminder goes
   to each live booking 23 to 24 hours out, once; a booking made inside its
   last day, a cancelled one and one already reminded get none. A run that
   was skipped is made up by the next. */

const H = 36e5;
let store: FakeStore;
let client: FakeEmail;
let env: Parameters<typeof remind>[0];

const rec = (id: string, hoursOut: number, more: Partial<BookingRecord> = {}): BookingRecord => ({
  id,
  eventId: `ev_${id}`,
  slug: "portraits",
  session: "Portraits",
  start: new Date(Date.now() + hoursOut * H).toISOString(),
  end: new Date(Date.now() + (hoursOut + 1) * H).toISOString(),
  timeZone: "America/Los_Angeles",
  name: "QA Test",
  email: `${id}@example.com`,
  at: new Date(Date.now() - 7 * 24 * H).toISOString(),
  ...more,
});

beforeEach(() => {
  store = new FakeStore();
  client = new FakeEmail();
  env = {
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: store }, {})) as never,
    CLIENT_EMAIL: client as never,
    BOOKING_SECRET: "booking-secret-for-tests",
    WORKER_KEY: "worker-key-for-tests",
  };
});

describe("reminders", () => {
  it("mails each live booking once in its last day, and no other", async () => {
    await saveBooking(store, rec("due", 23.5, { intent: "pi_TEST1234567890" }));
    await saveBooking(store, rec("early", 25));
    await saveBooking(store, rec("started", -1));
    // An hour was skipped: 22 hours out and never reminded still gets one.
    await saveBooking(store, rec("missed", 22));
    await saveBooking(store, rec("gone", 23.5, { cancelled: new Date().toISOString() }));
    await saveBooking(store, rec("fresh", 23.5, { at: new Date().toISOString() }));

    const logged: unknown[] = [];
    env.SITE = {
      fetch: async (_: string, init: RequestInit) => (logged.push(JSON.parse(String(init.body))), Response.json({ logged: true })),
    } as never;
    expect(await remind(env)).toBe(2);
    // Each one is logged on the person's lead, through the site.
    expect(logged).toEqual([
      expect.objectContaining({ email: "due@example.com", kind: "reminder", booking: "due" }),
      expect.objectContaining({ email: "missed@example.com" }),
    ]);
    expect(client.sent.map((x) => x.to)).toEqual([
      expect.objectContaining({ email: "due@example.com" }),
      expect.objectContaining({ email: "missed@example.com" }),
    ]);
    const m = client.sent[0];
    expect(m.subject).toMatch(/^Tomorrow: Portraits, /);
    expect(String(m.text)).toContain("See you tomorrow.");
    expect(String(m.text)).toContain("a cancellation keeps the deposit");
    expect(String(m.text)).toContain("https://juliangigola.com/booking/due?t=");

    // The next hour does not send it again.
    expect(await remind(env)).toBe(0);
    expect(client.sent).toHaveLength(2);
  });

  it("words a mini's reminder as a payment, never a deposit, and as a mini session", async () => {
    const mini: Mini = {
      slug: "reminder-minis",
      title: "Valentine's minis",
      day: "2026-11-12",
      first: 600,
      last: 680,
      length: 20,
      price: 150,
      look: "x",
      place: "Studio in San Jose.",
    };
    MINIS.push(mini);
    try {
      await saveBooking(
        store,
        rec("mini", 23.5, { slug: mini.slug, session: mini.title, intent: "pi_TEST1234567890", deposit: 150, fee: 10 }),
      );
      expect(await remind(env)).toBe(1);
      const text = String(client.sent[0].text);
      expect(text).toContain("your mini session is tomorrow");
      expect(text).toContain("a cancellation keeps the payment");
      expect(text).toContain("Paid in full: $150.00");
      expect(text).not.toMatch(/deposit|balance/i);
    } finally {
      MINIS.length = 0;
    }
  });

  it("retries a failed send once the next hour, and sends it only once", async () => {
    await saveBooking(store, rec("due", 23.5));
    client.broken = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await remind(env)).toBe(0);
    expect((await findBooking(store, "due"))?.remindFailed).toBeTruthy();
    client.broken = false;
    expect(await remind(env)).toBe(1);
    expect(await remind(env)).toBe(0);
    expect(client.sent).toHaveLength(1);
    expect((await findBooking(store, "due"))?.reminded).toBeTruthy();
    err.mockRestore();
  });

  it("after a second failure marks it done and tells hello@ the time and kind, never the client's address", async () => {
    await saveBooking(store, rec("due", 23.5));
    // Mail to the client fails; mail to hello@ goes through.
    const send = client.send.bind(client);
    client.send = async (m) => {
      if (m.to !== "hello@juliangigola.com") throw new Error("destination not verified");
      return send(m);
    };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await remind(env)).toBe(0);
    expect(client.sent).toHaveLength(0);
    expect(await remind(env)).toBe(0);
    expect(client.sent).toHaveLength(1);
    const alert = client.sent[0];
    expect(alert.from).toEqual(expect.objectContaining({ email: "book@juliangigola.com" }));
    expect(alert.subject).toMatch(/^Reminder not sent: Portraits, Nov 12, 2026/);
    expect(String(alert.text)).toContain("day-before reminder");
    expect(JSON.stringify(alert)).not.toContain("due@example.com");
    expect((await findBooking(store, "due"))?.reminded).toBeTruthy();
    // Done: no third try, no second alert.
    expect(await remind(env)).toBe(0);
    expect(client.sent).toHaveLength(1);
    err.mockRestore();
  });

  it("a retry is marked done before it sends, so a crash mid-send never mails twice", async () => {
    await saveBooking(store, rec("due", 23.5, { remindFailed: new Date().toISOString() }));
    let markedAtSend: string | undefined;
    client.send = async () => {
      markedAtSend ??= (await findBooking(store, "due"))?.reminded;
      throw new Error("crash");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    await remind(env);
    // The mark was already stored when the send started.
    expect(markedAtSend).toBeTruthy();
    expect(await dueReminders(store)).toEqual([]);
  });

  it("retries a failed heads-up the same way", async () => {
    await saveBooking(store, rec("paid", 60, { intent: "pi_TEST1234567890" }));
    client.broken = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await remind(env)).toBe(0);
    expect((await findBooking(store, "paid"))?.headsFailed).toBeTruthy();
    client.broken = false;
    expect(await remind(env)).toBe(1);
    expect(await remind(env)).toBe(0);
    expect(client.sent).toHaveLength(1);
    expect((await findBooking(store, "paid"))?.headsUp).toBeTruthy();
  });

  it("a call reads as a call", async () => {
    await saveBooking(
      store,
      rec("call", 23.5, { slug: "music-call", session: "Music call", call: true, where: "https://meet.google.com/abc-defg-hij" }),
    );
    await remind(env);
    expect(String(client.sent[0].text)).toContain("Talk tomorrow.");
    expect(String(client.sent[0].text)).not.toContain("deposit");
  });
});
