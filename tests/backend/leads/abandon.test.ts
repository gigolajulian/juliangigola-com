import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, LEADS_KEY, leadOf, refusesTargets } from "../fakes";
import { parseAbandon } from "@/lib/booking/abandon";
import { ABANDON_DAILY_CAP, abandonMail, recordAbandon, sendAbandonMails, type AbandonEnv } from "@/lib/leads/abandon";
import { buryLead, recordLead } from "@/lib/leads/lead-store";
import { sealer } from "@/lib/seal";
import type { Lead } from "@/lib/leads/leads";

/* A visitor who typed their email on a paid session's details step and left (`lib/leads/abandon.ts`): what the beacon
   route accepts, the lead it makes, who it never makes one for, what ends it, and the one follow-up mail (flag off by
   default). The mailer is a FakeEmail: nothing is sent. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { POST: beacon } = await import("@/app/api/book/abandon/route");
const { POST: follow } = await import("@/app/api/leads/abandon/route");

const HOUR = 3600e3;
const T0 = Date.parse("2026-12-15T20:00:00Z");
const SLOT = new Date(Math.ceil(Date.now() / 864e5) * 864e5 + 3 * 864e5 + 18 * 36e5).toISOString();
const BODY = { slug: "portraits", email: "ana@example.com", name: "Ana B", slot: SLOT };
const post = (body: unknown) => beacon(new Request("https://juliangigola.com/api/book/abandon", { method: "POST", body: JSON.stringify(body) }));

let kv: FakeKV;
let client: FakeEmail;
let env: Record<string, unknown>;
const leadKeys = () => [...kv.data.keys()].filter((k) => k.startsWith("lead:"));
const mailed = () => client.sent.length;

beforeEach(() => {
  kv = new FakeKV();
  client = new FakeEmail();
  env = { INBOX: kv, LEADS_KEY, CLIENT_EMAIL: client, WORKER_KEY: "worker-key", PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) } };
  ctx.env = env;
});

describe("parseAbandon", () => {
  it("takes a paid session's event slug and a valid address, and caps the rest", () => {
    const p = parseAbandon({ ...BODY, name: "x".repeat(200), phone: "+14155550123", source: "s".repeat(90) }, T0);
    expect(p).toMatchObject({ ok: true, slug: "portraits", email: "ana@example.com", slot: SLOT, phone: "+14155550123" });
    expect(p.ok && p.name.length).toBe(80);
    expect(p.ok && p.source?.length).toBe(40);
  });

  it("refuses a call, an unknown slug, a prototype key and a bad address", () => {
    for (const slug of ["consultation", "nope", "constructor", "", 3]) expect(parseAbandon({ ...BODY, slug }).ok).toBe(false);
    for (const email of ["", "ana", "a@b", 7, "ana@example.com ".repeat(20)]) expect(parseAbandon({ ...BODY, email }).ok).toBe(false);
    expect(parseAbandon(null).ok).toBe(false);
  });

  it("drops a phone that is not a number and a time out of reach, but keeps the person", () => {
    const p = parseAbandon({ ...BODY, phone: "call me", slot: "2031-01-01T00:00:00Z" }, T0);
    expect(p).toMatchObject({ ok: true, email: "ana@example.com" });
    expect(p.ok && "phone" in p).toBe(false);
    expect(p.ok && "slot" in p).toBe(false);
    const old = parseAbandon({ ...BODY, slot: "2020-01-01T00:00:00Z" }, T0);
    expect(old.ok && "slot" in old).toBe(false);
  });

  it("answers quietly to the honeypot", () => {
    expect(parseAbandon({ ...BODY, company: "Acme" })).toMatchObject({ ok: false, quiet: true });
  });
});

describe("POST /api/book/abandon", () => {
  // The route reads the real clock: pin it to T0 so SLOT stays in the future.
  beforeEach(() => vi.useFakeTimers({ now: T0, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("keeps a new lead marked left the booking, at Inquiry, and always answers ok", async () => {
    const res = await post(BODY);
    expect(await res.json()).toEqual({ ok: true });
    const lead = (await leadOf(kv, BODY.email))!;
    expect(lead).toMatchObject({
      email: "ana@example.com",
      name: "Ana B",
      stage: "Inquiry",
      kind: "portraits",
      source: "Booking page",
      unread: true,
      abandoned: { slug: "portraits", slot: SLOT },
    });
    expect(lead.events.map((e) => e.kind)).toEqual(["abandoned"]);
    expect(lead.events[0].note).toMatch(/^Portraits, /);
  });

  it("stores a source it is given, nothing more", async () => {
    await post({ ...BODY, source: "instagram.com" });
    expect((await leadOf(kv, BODY.email))!.source).toBe("instagram.com");
  });

  it("folds a repeat of the same beacon once", async () => {
    await post(BODY);
    await post(BODY);
    expect((await leadOf(kv, BODY.email))!.events).toHaveLength(1);
  });

  it("refuses what is not a booking and keeps the honeypot's post out", async () => {
    expect((await post({ ...BODY, slug: "consultation" })).status).toBe(400);
    expect((await post({ ...BODY, email: "nope" })).status).toBe(400);
    expect(await (await post({ ...BODY, company: "Acme" })).json()).toEqual({ ok: true });
    expect(leadKeys()).toEqual([]);
  });

  it("is rate limited per person typed in", async () => {
    env.PUBLIC_WRITE_LIMIT = refusesTargets();
    expect((await post(BODY)).status).toBe(429);
    expect(leadKeys()).toEqual([]);
  });

  it("stops at the day's ceiling", async () => {
    await kv.put(`abandon:cap:${new Date().toISOString().slice(0, 10)}`, String(ABANDON_DAILY_CAP));
    expect(await (await post(BODY)).json()).toEqual({ ok: true });
    expect(leadKeys()).toEqual([]);
  });

  it("keeps nothing without LEADS_KEY, and still says ok", async () => {
    delete env.LEADS_KEY;
    expect(await (await post(BODY)).json()).toEqual({ ok: true });
    expect(kv.puts).toEqual([]);
  });
});

describe("who it never makes a lead for", () => {
  const ok = (email: string) => ({ ok: true as const, slug: "portraits", email, name: "", slot: SLOT });

  it("adds a line, not a lead, for a Gmail address that differs only by dots and a tag", async () => {
    await recordLead(env as never, "ana.b@gmail.com", { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry", ref: "msg:1" }, name: "Ana", kind: "portraits" });
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id("ana.b@gmail.com");
    const before = (await leadOf(kv, "ana.b@gmail.com"))!;
    await kv.put(`lead:${id}`, await s.seal({ ...before, unread: false, archivedAt: "2026-12-02T00:00:00Z" }));
    expect(await recordAbandon(env as never, ok("anab@gmail.com"), T0)).toBe("kept");
    // the same session and time from another spelling of the address folds into the same line
    expect(await recordAbandon(env as never, ok("a.n.a.b+shoot@gmail.com"), T0)).toBe("same");
    expect(leadKeys()).toHaveLength(1);
    const lead = (await leadOf(kv, "ana.b@gmail.com"))!;
    expect(lead.events.filter((e) => e.kind === "abandoned")).toHaveLength(1);
    // not news, not marked, not out of Archived, still an inquiry
    expect(lead).toMatchObject({ unread: false, archivedAt: "2026-12-02T00:00:00Z", stage: "Inquiry" });
    expect(lead.abandoned).toBeUndefined();
  });

  it("never makes a lead again for someone deleted for good", async () => {
    await recordAbandon(env as never, ok("ana@example.com"), T0);
    const s = (await sealer(LEADS_KEY))!;
    await buryLead(kv as never, s, await s.id("ana@example.com"));
    expect(leadKeys()).toEqual([]);
    expect(await recordAbandon(env as never, ok("ana@example.com"), T0 + HOUR)).toBe("gone");
    expect((await post(BODY)).status).toBe(200);
    expect(leadKeys()).toEqual([]);
  });
});

describe("what ends it", () => {
  const leave = () => recordAbandon(env as never, { ok: true, slug: "portraits", email: "ana@example.com", name: "Ana", slot: SLOT }, T0);
  it.each(["booking", "call", "inquiry", "wrote", "replied"] as const)("a %s takes over: the mark clears", async (kind) => {
    await leave();
    await recordLead(env as never, "ana@example.com", { event: { at: "2026-12-15T21:00:00Z", kind, ref: `x:${kind}` } });
    const lead = (await leadOf(kv, "ana@example.com")) as Lead;
    expect(lead.abandoned).toBeUndefined();
  });

  it("a second leave on a marked lead keeps one lead and the newer time", async () => {
    await leave();
    await recordAbandon(env as never, { ok: true, slug: "headshots", email: "ana@example.com", name: "", slot: undefined }, T0 + HOUR);
    const lead = (await leadOf(kv, "ana@example.com"))!;
    expect(leadKeys()).toHaveLength(1);
    expect(lead.abandoned).toMatchObject({ slug: "headshots", at: new Date(T0 + HOUR).toISOString() });
  });
});

describe("the follow-up mail", () => {
  const on = () => ({ ...env, ABANDON_MAIL_ON: "1" }) as unknown as AbandonEnv;
  const leave = (email = "ana@example.com", at = T0) => recordAbandon(env as never, { ok: true, slug: "portraits", email, name: "Ana", slot: SLOT }, at);

  it("sends nothing with the flag off, however long they have been gone", async () => {
    await leave();
    expect(await sendAbandonMails(env as never, T0 + 3 * HOUR)).toEqual({ off: true, sent: 0 });
    expect(await sendAbandonMails({ ...env, ABANDON_MAIL_ON: "0" } as never, T0 + 3 * HOUR)).toEqual({ off: true, sent: 0 });
    expect(mailed()).toBe(0);
  });

  it("with the flag on, mails once, two hours on, and logs it on the lead", async () => {
    await leave();
    expect(await sendAbandonMails(on(), T0 + HOUR)).toEqual({ off: false, sent: 0 });
    expect(await sendAbandonMails(on(), T0 + 3 * HOUR)).toEqual({ off: false, sent: 1 });
    expect(await sendAbandonMails(on(), T0 + 4 * HOUR)).toEqual({ off: false, sent: 0 });
    expect(mailed()).toBe(1);
    const m = client.sent[0] as { to: { email: string }; from: { email: string }; subject: string; text: string };
    expect(m.to).toEqual({ email: "ana@example.com" });
    expect(m.from.email).toBe("book@juliangigola.com");
    expect(m.subject).toBe("Your portrait session");
    expect(m.text).toContain("https://juliangigola.com/book/portraits");
    const lead = (await leadOf(kv, "ana@example.com"))!;
    expect(lead.abandoned?.mailed).toBeTruthy();
    expect(lead.events.some((e) => e.kind === "mail" && e.mail?.kind === "abandon")).toBe(true);
  });

  it("never mails someone who booked, was answered, is archived or is long gone", async () => {
    await leave("booked@example.com");
    await recordLead(env as never, "booked@example.com", { event: { at: new Date(T0 + HOUR).toISOString(), kind: "booking", ref: "bk_1" } });
    await leave("old@example.com", T0 - 30 * HOUR);
    await leave("arch@example.com");
    await recordLead(env as never, "arch@example.com", { event: { at: new Date(T0 + HOUR).toISOString(), kind: "archive" }, on: true });
    expect(await sendAbandonMails(on(), T0 + 3 * HOUR)).toMatchObject({ sent: 0 });
    expect(mailed()).toBe(0);
  });

  it("does not mail a person deleted for good, or send when the mailer is missing", async () => {
    await leave();
    const s = (await sealer(LEADS_KEY))!;
    await buryLead(kv as never, s, await s.id("ana@example.com"));
    expect(await sendAbandonMails(on(), T0 + 3 * HOUR)).toMatchObject({ sent: 0 });
    await leave("b@example.com");
    expect(await sendAbandonMails({ ...on(), CLIENT_EMAIL: undefined } as never, T0 + 3 * HOUR)).toMatchObject({ sent: 0 });
    expect(mailed()).toBe(0);
  });

  it("a failed send is not tried again", async () => {
    await leave();
    client.broken = true;
    expect(await sendAbandonMails(on(), T0 + 3 * HOUR)).toMatchObject({ sent: 0 });
    client.broken = false;
    expect(await sendAbandonMails(on(), T0 + 4 * HOUR)).toMatchObject({ sent: 0 });
    expect(mailed()).toBe(0);
  });

  it("keeps Portraits picked with digitals: on the lead, in the mail and on its link", async () => {
    expect((await post({ ...BODY, slug: "digitals", extras: "editorial,rush" })).status).toBe(200);
    const lead = (await leadOf(kv, BODY.email)) as Lead;
    expect(lead.abandoned).toMatchObject({ slug: "digitals", extras: "editorial" });
    const { text } = abandonMail(lead.abandoned!, T0);
    expect(text).toContain("You started booking a studio digitals session with portraits and stopped");
    expect(text).toContain("https://juliangigola.com/book/studio-digitals?add=editorial");
    // picked on another session it is nothing
    expect(parseAbandon({ ...BODY, extras: "editorial" })).not.toHaveProperty("extras");
    expect(abandonMail({ slug: "digitals" }, T0).text).not.toMatch(/editorial|with portraits/);
  });

  it("keeps a model test picked with digitals: in the mail and on its link", () => {
    const { subject, text } = abandonMail({ slug: "digitals", extras: "modeltest" }, T0);
    expect(subject).toBe("Your studio digitals session with a model test");
    expect(text).toContain("https://juliangigola.com/book/studio-digitals?add=modeltest");
  });

  it("writes held only when a hold is given", () => {
    const plain = abandonMail({ slug: "portraits", slot: SLOT }, T0);
    expect(plain.text).not.toMatch(/held/i);
    expect(plain.html).not.toMatch(/held/i);
    expect(plain.text).toContain("I can't hold a time until the deposit is paid");
    const held = abandonMail({ slug: "portraits", slot: SLOT, heldUntil: T0 + 10 * 60e3 }, T0);
    expect(held.text).toMatch(/held until/);
    // a hold already over is not claimed
    expect(abandonMail({ slug: "portraits", slot: SLOT, heldUntil: T0 - 1 }, T0).text).not.toMatch(/held/i);
  });

  it("greets by a checked first name, else plain Hi", () => {
    expect(abandonMail({ slug: "portraits", name: "ana lee" }, T0).text.split("\n")[0]).toBe("Hi Ana,");
    expect(abandonMail({ slug: "portraits", name: "Zo\u00eb" }, T0).text.split("\n")[0]).toBe("Hi Zo\u00eb,");
    expect(abandonMail({ slug: "portraits" }, T0).text.split("\n")[0]).toBe("Hi,");
    for (const bad of ["<b>x</b>", "http://x.co", "a".repeat(30), "123"]) expect(abandonMail({ slug: "portraits", name: bad }, T0).text.split("\n")[0]).toBe("Hi,");
    expect(abandonMail({ slug: "portraits", name: "<b>x</b>" }, T0).html).not.toContain("<b>x");
    expect(abandonMail({ slug: "portraits" }, T0).subject).toBe("Your portrait session");
  });

  it("names a slot only while it is ahead, and no typed text", () => {
    expect(abandonMail({ slug: "digitals", slot: SLOT }, T0).text).toContain("You had ");
    expect(abandonMail({ slug: "digitals", slot: SLOT }, Date.parse(SLOT) + 1).text).not.toContain("You had ");
    expect(abandonMail({ slug: "digitals" }, T0).text).toContain("https://juliangigola.com/book/studio-digitals");
  });
});

describe("POST /api/leads/abandon", () => {
  const ask = (auth?: string) =>
    follow(new Request("https://juliangigola.com/api/leads/abandon", { method: "POST", headers: auth ? { authorization: auth } : {} }));
  it("is the booking Worker's: no bearer, no run", async () => {
    expect((await ask()).status).toBe(401);
    expect((await ask("Bearer nope")).status).toBe(401);
  });
  it("answers off, and sends nothing, with the flag unset", async () => {
    await recordAbandon(env as never, { ok: true, slug: "portraits", email: "ana@example.com", name: "", slot: SLOT }, Date.now() - 3 * HOUR);
    expect(await (await ask("Bearer worker-key")).json()).toEqual({ off: true, sent: 0 });
    expect(mailed()).toBe(0);
  });
  it("with the flag on mails the one who left three hours ago, once", async () => {
    env.ABANDON_MAIL_ON = "1";
    await recordAbandon(env as never, { ok: true, slug: "portraits", email: "ana@example.com", name: "", slot: SLOT }, Date.now() - 3 * HOUR);
    expect(await (await ask("Bearer worker-key")).json()).toEqual({ off: false, sent: 1 });
    expect(await (await ask("Bearer worker-key")).json()).toEqual({ off: false, sent: 0 });
    expect(mailed()).toBe(1);
  });
});
