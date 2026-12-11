import { beforeEach, describe, expect, it, vi } from "vitest";
import { COOLDOWN_MS, DAILY_CAP, dayKey } from "@/lib/leads/enquiry";
import { FakeEmail, FakeKV, FakeStore, fakeLock, LEADS_KEY, reply } from "../../backend/fakes";
import { BookingLock } from "@/worker/booking-lock";
import { byCodeUnit } from "@/lib/utils";

/* The contact form's server action (`lib/leads/enquiry-action.ts`). Its one
   rule: an enquiry never disappears quietly. Stored, or a mailto handed
   back that says why; the mail copy is best effort and never turns a
   stored enquiry into an error. No real mail is sent: EMAIL is a fake. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown>, cf: {} as Record<string, unknown>, ip: "203.0.113.7", host: "localhost:3000" }));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: async () => ({ env: ctx.env, cf: ctx.cf, ctx: { waitUntil: () => {} } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": ctx.ip, host: ctx.host }) }));

const { submitEnquiry } = await import("@/lib/leads/enquiry-action");

const form = (fields: Record<string, string | string[] | File[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const GOOD = { type: "portrait", name: "QA Test", email: "qa@example.com", detail: "Oct, SF", message: "A portrait session." };
const send = (fields: Record<string, string | string[] | File[]> = GOOD) => submitEnquiry({ status: "idle" }, form(fields));

let kv: FakeKV, email: FakeEmail, assets: { fetch: ReturnType<typeof vi.fn> };
beforeEach(() => {
  kv = new FakeKV();
  email = new FakeEmail();
  assets = { fetch: vi.fn(async () => reply("jpegbytes", 200, { "content-type": "image/jpeg" })) };
  ctx.env = { INBOX: kv, EMAIL: email, ASSETS: assets, LEADS_KEY };
  ctx.cf = { country: "US" };
  ctx.ip = `203.0.113.${Math.floor(Math.random() * 250)}`;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const msgs = () => [...kv.data.keys()].filter((k) => k.startsWith("msg:"));

describe("submitEnquiry", () => {
  it("on the live site, stores nothing without a Turnstile token and hands back the email link", async () => {
    ctx.host = "juliangigola.com";
    ctx.env = { ...ctx.env, TURNSTILE_SECRET: "real" };
    try {
      const res = await send();
      expect(res).toMatchObject({ status: "error", message: expect.stringContaining("bot check") });
      expect(res.mailto).toMatch(/^mailto:/);
      expect(kv.puts).toEqual([]);
      expect(email.sent).toEqual([]);
    } finally {
      ctx.host = "localhost:3000";
    }
  });

  it("answers the honeypot with success and stores nothing", async () => {
    const res = await send({ ...GOOD, company: "Spam LLC" });
    expect(res.status).toBe("sent");
    expect(kv.puts).toEqual([]);
    expect(email.sent).toEqual([]);
  });

  it("returns field errors and echoes the values, storing nothing", async () => {
    const res = await send({ type: "portrait", name: "", email: "not-an-email", message: "" });
    expect(res.status).toBe("error");
    expect(Object.keys(res.errors!).sort(byCodeUnit)).toEqual(["email", "message", "name"]);
    expect(res.values).toMatchObject({ email: "not-an-email" });
    expect(kv.puts).toEqual([]);
  });

  it("stores a good enquiry with its summary, cooldown and day count, then mails a copy", async () => {
    const res = await send();
    expect(res.status).toBe("sent");
    const [key] = msgs();
    expect((await kv.row(key))).toMatchObject({
      type: "portrait",
      name: "QA Test",
      email: "qa@example.com",
      detail: "Oct, SF",
      country: "US",
      read: false,
    });
    expect(await kv.summaryOf(key)).toMatchObject({ name: "QA Test", email: "qa@example.com", read: false });
    // Sealed: no name, address or message in the value or the metadata KV lists.
    const raw = JSON.stringify(kv.data.get(key));
    for (const s of ["QA Test", "qa@example.com", "Oct, SF", "A portrait session"]) expect(raw).not.toContain(s);
    expect(kv.data.get(key)!.metadata).toMatchObject({ type: "portrait", read: false });
    const cool = [...kv.data.keys()].find((k) => k.startsWith("cool:"))!;
    expect(cool).toMatch(/^cool:[0-9a-f]{32}$/);
    expect(cool).not.toContain(ctx.ip);
    expect(kv.data.get(cool)!.ttl).toBe(COOLDOWN_MS / 1000);
    expect(kv.data.get(dayKey(Date.now()))!.value).toBe("1");
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]).toMatchObject({ to: "contact@juliangigola.com", replyTo: "hello@juliangigola.com" });
    const m = email.sent[0] as { text: string; html: string };
    expect(m.text).toMatch(/^Reply to QA:\nmailto:qa@example\.com\?subject=Your%20\w+%20inquiry\n/);
    expect(m.html).toContain('<a href="mailto:qa@example.com?subject=Your%20');
    expect(m.text).not.toContain("Reply to this email");
  });

  it("still says sent and mails the copy when KV refuses the day count", async () => {
    const put = kv.put.bind(kv);
    kv.put = async (k, v, o) => {
      if (k === dayKey(Date.now())) throw new Error("KV PUT failed: 429 Too Many Requests");
      return put(k, v, o);
    };
    expect((await send()).status).toBe("sent");
    expect(msgs()).toHaveLength(1);
    expect(email.sent).toHaveLength(1);
  });

  it("keeps a header out of the name: no newline reaches the stored copy", async () => {
    await send({ ...GOOD, name: "QA\r\nBcc: victim@example.com" });
    expect((await kv.row(msgs()[0])).name).toBe("QA Bcc: victim@example.com");
  });

  it("without LEADS_KEY stores nothing, spends no cooldown, hands back the mailto and tells hello@", async () => {
    delete ctx.env.LEADS_KEY;
    const res = await send();
    expect(res.status).toBe("unconfigured");
    expect(res.mailto).toMatch(/^mailto:/);
    // The only write is the alert's own quiet-hour key: no row, no cooldown, no day count.
    expect(kv.puts.filter((k) => /^(msg|cool|count|ref):/.test(k))).toEqual([]);
    expect(email.sent.some((m) => String(m.subject).includes("LEADS_KEY"))).toBe(true);
  });

  it("holds a second enquiry from the same sender inside five minutes, with a mailto", async () => {
    expect((await send()).status).toBe("sent");
    const again = await send();
    expect(again.status).toBe("error");
    expect(again.message).toMatch(/write again in 5 minutes/);
    expect(again.mailto).toMatch(/^mailto:contact@juliangigola\.com\?subject=/);
    expect(msgs()).toHaveLength(1);
  });

  it("stops at the daily cap and hands back the mailto", async () => {
    await kv.put(dayKey(Date.now()), String(DAILY_CAP));
    const res = await send();
    expect(res.status).toBe("unconfigured");
    expect(res.mailto).toBeTruthy();
    expect(msgs()).toEqual([]);
  });

  it("mails hello@ when the daily cap shuts the form, once an hour however many are turned away", async () => {
    await kv.put(dayKey(Date.now()), String(DAILY_CAP));
    await send();
    await send({ ...GOOD, email: "other@example.com" });
    const alerts = email.sent.filter((m) => String(m.subject).includes("contact form shut for today"));
    expect(alerts).toHaveLength(1);
  });

  it("lets one of two sends at once take the last place of the day, through the booking lock", async () => {
    const storage = new FakeStore();
    await storage.put("quota:contact", { day: new Date().toISOString().slice(0, 10), count: DAILY_CAP - 1 });
    ctx.env.BOOKING_LOCK = fakeLock(new BookingLock({ storage } as never, {}));
    // Two senders, so the cooldown passes both: only the quota stands between them.
    const ips = ["198.51.100.1", "198.51.100.2"];
    const keep = ctx.ip;
    Object.defineProperty(ctx, "ip", { get: () => ips.shift() ?? keep, configurable: true });
    const both = await Promise.all([send(), send({ ...GOOD, email: "other@example.com" })]);
    Object.defineProperty(ctx, "ip", { value: keep, writable: true, configurable: true });
    expect(both.map((r) => r.status).sort()).toEqual(["sent", "unconfigured"]);
    expect(msgs()).toHaveLength(1);
  });

  it("falls back to the day count when the lock has no quota yet, and still stops at the cap", async () => {
    ctx.env.BOOKING_LOCK = fakeLock({ fetch: async () => Response.json({ error: "unknown op" }, { status: 400 }) });
    await kv.put(dayKey(Date.now()), String(DAILY_CAP));
    expect((await send()).status).toBe("unconfigured");
    expect(msgs()).toEqual([]);
  });

  it("says so plainly when the build has no inbox, with the message ready to send", async () => {
    ctx.env = {};
    const res = await send();
    expect(res.status).toBe("unconfigured");
    expect(decodeURIComponent(res.mailto!)).toContain("A portrait session.");
  });

  it("hands back the mailto when the store fails, never a false success", async () => {
    kv.broken = true;
    const res = await send();
    expect(res.status).toBe("unconfigured");
    expect(res.mailto).toBeTruthy();
  });

  it("still says sent when only the mail copy fails: the stored copy is the record", async () => {
    email.broken = true;
    expect((await send()).status).toBe("sent");
    expect(msgs()).toHaveLength(1);
  });

  it("sends the visitor one got-it note from book@, reply-to hello@, with no reply-time promise", async () => {
    const client = new FakeEmail();
    ctx.env = { ...ctx.env, CLIENT_EMAIL: client };
    expect((await send()).status).toBe("sent");
    expect(client.sent).toHaveLength(1);
    const m = client.sent[0] as { to: { email: string }; from: { email: string }; replyTo: string; subject: string; text: string };
    expect(m).toMatchObject({ to: { email: "qa@example.com" }, from: { email: "book@juliangigola.com" }, replyTo: "hello@juliangigola.com", subject: "Got your note" });
    // Fixed text: nothing typed goes back out (audit 8).
    expect(m.text).not.toContain("A portrait session.");
    expect(m.text).not.toMatch(/24 hours|within a day/);
    await send({ ...GOOD, company: "Spam LLC" });
    expect(client.sent).toHaveLength(1);
  });

  it("still says sent when the got-it note fails", async () => {
    const client = new FakeEmail();
    client.broken = true;
    ctx.env = { ...ctx.env, CLIENT_EMAIL: client };
    expect((await send()).status).toBe("sent");
    expect(msgs()).toHaveLength(1);
    expect(email.sent).toHaveLength(1);
  });

  it("mails again without the images when the mail with them is refused", async () => {
    const send1 = email.send.bind(email);
    email.send = async (msg) => {
      if ((msg.attachments as unknown[]).length) throw new Error("message too large");
      return send1(msg);
    };
    expect((await send({ ...GOOD, picks: "/work/nova/01.jpg" })).status).toBe("sent");
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0].attachments).toEqual([]);
    expect(email.sent[0].text).toContain("1 image(s) were too large to attach");
    expect(email.sent[0].html).not.toContain("cid:");
  });

  it("keeps picks of the site's own shape only, at most eight, and attaches them inline", async () => {
    const good = Array.from({ length: 10 }, (_, i) => `/work/nova/0${i}.jpg`);
    const res = await send({ ...GOOD, picks: [...good, "https://evil.example/x.jpg", "/work/../../etc/passwd"].join("\n") });
    expect(res.status).toBe("sent");
    const stored = (await kv.row(msgs()[0]));
    expect(stored.picks).toEqual(good.slice(0, 8));
    const inline = (email.sent[0].attachments as { disposition: string; contentId?: string }[]).filter((a) => a.disposition === "inline");
    expect(inline.map((a) => a.contentId)).toEqual(Array.from({ length: 8 }, (_, i) => `pick-${i}`));
  });

  it("stores uploaded images beside the enquiry, JPEG and PNG only, real ones, within the size limits", async () => {
    const HEIC = [0, 0, 0, 0x18, ...[..."ftypheic"].map((c) => c.charCodeAt(0))];
    const HEAD: Record<string, number[]> = {
      "image/jpeg": [0xff, 0xd8, 0xff],
      "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      "image/heic": HEIC,
      "": HEIC,
    };
    const img = (name: string, size: number, type = "image/jpeg", head = HEAD[type] ?? []) => {
      const b = new Uint8Array(size);
      b.set(head);
      return new File([b], name, { type });
    };
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], "x.svg", { type: "image/svg+xml" });
    const res = await send({
      ...GOOD,
      refs: [
        img("a.jpg", 1000),
        img("notes.pdf", 1000, "application/pdf"),
        svg,
        img("fake.jpg", 1000, "image/jpeg", [0x3c, 0x73, 0x76, 0x67]), // an SVG calling itself a JPEG
        img("huge.jpg", 7 * 1024 * 1024),
        img("b.png", 2000, "image/png"),
        img("c.heic", 1500, "image/heic"),
        img("d.HEIC", 1500, ""), // no type, as a browser that does not know HEIC sends it
        img("fake.heic", 1500, "image/heic", [0x3c, 0x73, 0x76, 0x67]),
      ],
    });
    expect(res.status).toBe("sent");
    const key = msgs()[0];
    expect((await kv.row(key)).files).toEqual(["a.jpg", "b.png", "c.heic", "d.HEIC"]);
    expect([...kv.data.keys()].filter((k) => k.startsWith(`ref:${key}:`)).length).toBe(4);
    expect(kv.data.get(`ref:${key}:1`)!.metadata).toEqual({ type: "image/png" });
    expect(kv.data.get(`ref:${key}:3`)!.metadata).toEqual({ type: "image/heic" });
  });

  it("keeps where it came from, checked, and mails it", async () => {
    ctx.cf = { country: "US", city: "San Jose", region: "California" };
    const context = JSON.stringify({
      page: "/book/events",
      path: "/",
      referrer: "https://www.instagram.com/juliangigola",
      utm: "source=ig",
      trail: ["/", "/portfolio/events", "javascript:alert(1)"],
      device: "phone",
    });
    await send({ ...GOOD, email: "ana@acme.studio", context });
    expect((await kv.row(msgs()[0])).context).toEqual({
      page: "/book/events",
      landing: "/",
      referrer: "www.instagram.com",
      utm: "source=ig",
      trail: ["/", "/portfolio/events"],
      device: "phone",
      place: "San Jose, California, US",
    });
    const text = email.sent[0].text as string;
    expect(text).toContain("Came in: www.instagram.com to / (source=ig)");
    expect(text).toContain("Company: https://acme.studio");
    expect(text).not.toContain("Country: US");
  });

  it("stores no context when the browser sent none", async () => {
    ctx.cf = {};
    await send({ ...GOOD, email: "qa@gmail.com" });
    expect((await kv.row(msgs()[0])).context).toBeUndefined();
    expect(email.sent[0].text).not.toContain("Company:");
  });

  it("files an unknown shoot type as other", async () => {
    await send({ ...GOOD, type: "<script>" });
    expect((await kv.row(msgs()[0])).type).toBe("other");
  });
});
