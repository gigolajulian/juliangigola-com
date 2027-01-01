import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, FakeStore, fakeLock, GOOGLE_OAUTH, TEST_ACCESS, LEADS_KEY } from "../fakes";
import { forgetToken } from "@/lib/google";
import { readLead, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent, leadStoreKey, type Lead } from "@/lib/leads/leads";
import { sealer } from "@/lib/seal";
import { forgetSignature, mime, SIGNATURE_FALLBACK } from "@/lib/leads/mail/build";
import { SETTLE_MS, sendDraft, sendKey } from "@/lib/leads/mail/send";
import { BookingLock } from "@/worker/booking-lock";

/* Phase 1 of the Leads email plan: Gmail drafts from the desk, and the
   one-send-per-draft rule. Gmail is faked: drafts, threads and Sent live in
   memory, and `sends` counts every call to drafts/send, which is the count
   of emails that would have gone out. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
// Julian's own Access sign-in stands in as the token "human", by header or cookie; the real check is tested in tests/lib/admin/access.test.ts.
vi.mock("@/lib/admin/access", async (real) => {
  const m = await real<typeof import("@/lib/admin/access")>();
  const verifyAccess = async (token?: string) => (token === "human" ? m.ADMIN_EMAIL : token === "qa" ? m.SERVICE : null);
  return { ...m, verifyAccess, viaAccess: async (r: Request) => (await verifyAccess(m.accessToken(r))) === m.ADMIN_EMAIL && m.ownWrite(r) };
});
const { POST, GET, DELETE } = await import("@/app/api/leads/draft/route");
const { GET: TRACK } = await import("@/app/api/leads/track/route");
const { POST: SEND } = await import("@/app/api/leads/send/route");

type Msg = { id: string; threadId: string; labelIds: string[]; internalDate: string; raw?: string };
let drafts: Map<string, Msg>;
let threads: Map<string, Msg[]>;
let sends: number;
/** What drafts/send does after Gmail has sent: "ok", throw before sending, or send and then lose the answer. */
let sendMode: "ok" | "lost-before" | "lost-after" | "refuse";
let scope: "ok" | "missing";
let sig: string | undefined;
let store: FakeStore;
let kv: FakeKV;
let n: number;

const decode = (raw: string) => {
  const b = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
};
/** The decoded MIME of a raw message, base64 parts decoded too. */
const plain = (raw: string) =>
  decode(raw).replace(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g, (_, b: string) =>
    new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\r\n/g, "")), (c) => c.charCodeAt(0))),
  );
const headersOf = (raw: string) =>
  Object.fromEntries([...decode(raw).matchAll(/^([\w-]+): (.*)$/gm)].map((m) => [m[1].toLowerCase(), m[2]]));
const meta = (m: Msg) => {
  const h = m.raw ? headersOf(m.raw) : {};
  return { ...m, payload: { headers: Object.entries(h).map(([name, value]) => ({ name, value })) } };
};

beforeEach(() => {
  forgetToken();
  forgetSignature();
  drafts = new Map();
  threads = new Map([["t-lead", [{ id: "m-in", threadId: "t-lead", labelIds: ["INBOX"], internalDate: "1", raw: "" }]]]);
  sends = 0;
  sendMode = "ok";
  scope = "ok";
  sig = "<div>SIG-LIVE</div>";
  n = 0;
  store = new FakeStore();
  kv = new FakeKV();
  ctx.env = {
    TEST_ACCESS,
    INBOX: kv,
    LEADS_KEY,
    GCAL_OAUTH: GOOGLE_OAUTH,
    BOOKING_SECRET: "test-booking-secret",
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: store }, { GCAL_OAUTH: GOOGLE_OAUTH })),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const path = new URL(url).pathname.replace("/gmail/v1/users/me", "");
    if (scope === "missing" && !path.startsWith("/settings"))
      return Response.json({ error: { message: "Request had insufficient authentication scopes." } }, { status: 403 });
    // Gmail is slow, so without the lock a second send would read the draft before the first one sends.
    await new Promise((go) => setTimeout(go, 3));
    if (path.startsWith("/settings/sendAs/")) return Response.json(sig === undefined ? {} : { signature: sig });
    if (path === "/messages/m-in")
      return Response.json({
        id: "m-in",
        threadId: "t-lead",
        payload: {
          headers: [
            { name: "Message-ID", value: "<in@example.com>" },
            { name: "References", value: "<first@example.com>" },
            { name: "Subject", value: "Portraits" },
          ],
        },
      });
    if (path === "/drafts" && method === "POST") {
      const id = `d${++n}`;
      const threadId = body.message.threadId ?? `t${n}`;
      drafts.set(id, { id: `m${n}`, threadId, labelIds: ["DRAFT"], internalDate: String(Date.now()), raw: body.message.raw });
      return Response.json({ id, message: { id: `m${n}`, threadId } });
    }
    if (path === "/drafts" && method === "GET") return Response.json({ drafts: [...drafts.keys()].map((id) => ({ id })) });
    if (path === "/drafts/send") {
      const d = drafts.get(body.id);
      if (!d) return Response.json({ error: { message: "Requested entity was not found." } }, { status: 404 });
      if (sendMode === "refuse") return Response.json({ error: { message: "Invalid To header" } }, { status: 400 });
      if (sendMode === "lost-before") throw new TypeError("network lost");
      sends++;
      drafts.delete(body.id);
      const sent = { ...d, id: `s${sends}`, labelIds: ["SENT"], internalDate: String(Date.now()) };
      threads.set(d.threadId, [...(threads.get(d.threadId) ?? []), sent]);
      if (sendMode === "lost-after") throw new TypeError("answer lost");
      return Response.json({ id: sent.id, threadId: d.threadId });
    }
    const sentOne = [...threads.values()].flat().find((m) => path === `/messages/${m.id}`);
    if (sentOne) return Response.json(meta(sentOne));
    const draft = /^\/drafts\/([^/]+)$/.exec(path)?.[1];
    if (draft) {
      const d = drafts.get(draft);
      if (!d) return Response.json({ error: { message: "Requested entity was not found." } }, { status: 404 });
      if (method === "DELETE") return (drafts.delete(draft), new Response(null, { status: 204 }));
      if (method === "PUT") {
        // Gmail gives the draft a new message on every update; the draft id stays.
        const next = { ...d, id: `m${++n}`, raw: body.message.raw };
        drafts.set(draft, next);
        return Response.json({ id: draft, message: { id: next.id, threadId: next.threadId } });
      }
      return Response.json({ id: draft, message: meta(d) });
    }
    const thread = /^\/threads\/([^/]+)$/.exec(path)?.[1];
    if (thread) return Response.json({ messages: threads.get(thread) ?? [] });
    return Response.json({ error: { message: "not faked" } }, { status: 404 });
  });
});

const admin = { "cf-access-jwt-assertion": "human" };
const call = (handler: (r: Request) => Promise<Response>, method: string, q = "", body?: unknown) =>
  handler(
    new Request(`https://juliangigola.com/api/leads/draft${q}`, {
      method,
      headers: admin,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
const MAIL = {
  to: "client@example.com",
  subject: "Your session",
  text: "Hi Ana,\n\nThe gallery: https://juliangigola.com/portfolio?x=1\n\nThanks,",
};
const lock = () => ctx.env.BOOKING_LOCK as ReturnType<typeof fakeLock>;
const lockSend = async (arg: { id: string; messageId?: string }) =>
  (
    await lock()
      .get()
      .fetch("https://lock/", { method: "POST", body: JSON.stringify({ op: "sendDraft", arg }) })
  ).json();
const newDraft = async () => ((await (await call(POST, "POST", "", MAIL)).json()) as { draft: { id: string; messageId: string } }).draft;

describe("the message built for Gmail", () => {
  it("has both parts, the signature once, links exactly as typed, and a plain sign-off", () => {
    const out = plain(btoa(mime({ ...MAIL, track: "abc" }, "<div>SIG</div>")));
    expect(out).toContain("From: Julian Gigola <hello@juliangigola.com>");
    expect(out).toContain("X-JG-Track: abc");
    expect(out).toContain("text/plain");
    expect(out.match(/<div>SIG<\/div>/g)).toHaveLength(1);
    expect(out).toContain('<a href="https://juliangigola.com/portfolio?x=1">');
    expect(out).not.toContain("google.com/url");
    expect(out).toMatch(/<p style="margin:0;[^"]*">Thanks,<\/p><br><div>SIG/);
  });

  it("keeps a typed newline out of the headers and encodes a non-ASCII subject", () => {
    const out = decode(btoa(mime({ ...MAIL, to: "a@example.com\r\nBcc: x@evil.test", subject: "Résumé" }, "")));
    expect(out).not.toMatch(/^Bcc:/m);
    expect(out).toContain("Subject: =?UTF-8?B?");
  });

  it("threads a reply: Re:, In-Reply-To, References", () => {
    const out = decode(btoa(mime({ ...MAIL, reply: { threadId: "t", messageId: "<in@x>", references: "<a@x>" } }, "")));
    expect(out).toContain("Subject: Re: Your session");
    expect(out).toContain("In-Reply-To: <in@x>");
    expect(out).toContain("References: <a@x> <in@x>");
  });
});

describe("/api/leads/draft", () => {
  it("refuses without the admin key", async () => {
    const res = await POST(new Request("https://juliangigola.com/api/leads/draft", { method: "POST", body: JSON.stringify(MAIL) }));
    expect(res.status).toBe(401);
    expect(drafts.size).toBe(0);
  });

  it("makes a Gmail draft with the live signature and logs drafted on the lead once, across edits", async () => {
    const res = await call(POST, "POST", "", MAIL);
    expect(res.status).toBe(201);
    const { draft } = (await res.json()) as { draft: { id: string; track: string } };
    const raw = drafts.get(draft.id)!.raw!;
    expect(plain(raw)).toContain("SIG-LIVE");
    expect(draft.track).toMatch(/^[0-9a-f]{24}$/);

    expect((await call(POST, "POST", "", { ...MAIL, id: draft.id, text: "Hi Ana,\n\nEdited.\n\nThanks," })).status).toBe(200);
    expect(drafts.size).toBe(1);
    expect(plain(drafts.get(draft.id)!.raw!)).toContain("Edited.");
    expect(headersOf(drafts.get(draft.id)!.raw!)["x-jg-track"]).toBe(draft.track);

    const s = (await sealer(LEADS_KEY))!;
    const lead = await readLead(kv as never, s, await s.id(MAIL.to));
    expect(lead?.events.filter((e) => e.kind === "drafted")).toHaveLength(1);
  });

  it("logs Ask Claude's draft as by Claude, and takes no other name for it", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const drafted = async (to: string) => (await readLead(kv as never, s, await s.id(to)))?.events.find((e) => e.kind === "drafted");
    expect((await call(POST, "POST", "", { ...MAIL, by: "claude" })).status).toBe(201);
    expect((await drafted(MAIL.to))?.by).toBe("claude");
    expect((await call(POST, "POST", "", { ...MAIL, to: "other@example.com", by: "julian" })).status).toBe(201);
    expect(await drafted("other@example.com")).not.toHaveProperty("by");
  });

  it("falls back to the recorded signature when Gmail has none", async () => {
    sig = undefined;
    const { id } = await newDraft();
    expect(plain(drafts.get(id)!.raw!)).toContain("Photographer &amp; Creative Director");
    expect(SIGNATURE_FALLBACK).toContain("Julian Gigola");
  });

  it("puts a reply in its thread", async () => {
    const { id } = await ((await call(POST, "POST", "", { ...MAIL, replyTo: "m-in" })).json() as Promise<{ draft: { id: string } }>).then(
      (j) => j.draft,
    );
    expect(drafts.get(id)!.threadId).toBe("t-lead");
    const h = headersOf(drafts.get(id)!.raw!);
    expect(h["in-reply-to"]).toBe("<in@example.com>");
    expect(h.references).toBe("<first@example.com> <in@example.com>");
  });

  it("leaves tracking off when asked", async () => {
    const { id } = await ((await call(POST, "POST", "", { ...MAIL, track: false })).json() as Promise<{ draft: { id: string } }>).then(
      (j) => j.draft,
    );
    expect(headersOf(drafts.get(id)!.raw!)["x-jg-track"]).toBeUndefined();
  });

  it("refuses two addresses or none", async () => {
    expect((await call(POST, "POST", "", { ...MAIL, to: "a@example.com, b@example.com" })).status).toBe(400);
    expect((await call(POST, "POST", "", { ...MAIL, to: "" })).status).toBe(400);
    expect(drafts.size).toBe(0);
  });

  it("says hello@ must allow Gmail drafts when the token lacks the scope", async () => {
    scope = "missing";
    const res = await call(POST, "POST", "", MAIL);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("reauth");
  });

  it("lists, reads and discards drafts, and never sends", async () => {
    const { id } = await newDraft();
    expect(((await (await call(GET, "GET")).json()) as { drafts: unknown[] }).drafts).toHaveLength(1);
    expect(((await (await call(GET, "GET", `?id=${id}`)).json()) as { draft: { id: string } }).draft.id).toBe(id);
    expect((await call(DELETE, "DELETE", `?id=${id}`)).status).toBe(200);
    expect(drafts.size).toBe(0);
    expect(sends).toBe(0);
  });

  it("won't change or discard a draft once it is sent", async () => {
    const { id } = await newDraft();
    await lockSend({ id });
    expect((await call(POST, "POST", "", { ...MAIL, id })).status).toBe(409);
    expect((await call(DELETE, "DELETE", `?id=${id}`)).status).toBe(409);
  });
});

describe("a PDF on the mail", () => {
  /** Bytes that are no text in any encoding, so a re-encode on the way would show. */
  const bytes = Uint8Array.from([37, 80, 68, 70, 45, 49, 46, 52, 10, ...Array.from({ length: 4000 }, (_, i) => (i * 7) % 256)]);
  const PDF = { name: "QUOTE Q1226 - ANA.pdf", data: Buffer.from(bytes).toString("base64") };
  const DOC = { ...MAIL, subject: "Quote Q1226, portraits", file: PDF };
  const attached = (raw: string) => {
    const b = /filename="QUOTE Q1226 - ANA\.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(decode(raw))?.[1];
    return b === undefined ? null : new Uint8Array(Buffer.from(b.replace(/\r\n/g, ""), "base64"));
  };
  const made = async (body: unknown = DOC) =>
    ((await (await call(POST, "POST", "", body)).json()) as { draft: { id: string; messageId: string } }).draft;
  const send = async (d: { id: string; messageId: string; paper?: string }) => (await call(SEND, "POST", "", d)).json() as Promise<{ status: string; lead?: Lead }>;
  const seed = async (o: Partial<Lead>) => {
    const s = (await sealer(LEADS_KEY))!;
    const at = "2026-12-01T00:00:00.000Z";
    const doc = (no: string) => ({ no, date: "2026-12-01", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0, at });
    const l = { email: MAIL.to, name: "Ana", stage: "Replied", stageAt: at, firstAt: at, lastAt: at, unread: false, events: [], quotes: [doc("Q1226")], invoices: [doc("1226")], ...o } as Lead;
    await writeLead(kv as never, s, await s.id(MAIL.to), l);
    return async () => (await readLead(kv as never, s, await s.id(MAIL.to)))!;
  };

  it("arrives byte for byte, beside both text parts", async () => {
    const raw = drafts.get((await made()).id)!.raw!;
    expect(attached(raw)).toEqual(bytes);
    expect(plain(raw)).toContain("SIG-LIVE");
    expect(decode(raw)).toContain("multipart/alternative");
  });

  it("stays on when tracking can't be noted and the draft is saved again without it", async () => {
    const real = ctx.env.BOOKING_LOCK as ReturnType<typeof fakeLock>;
    ctx.env.BOOKING_LOCK = { ...real, idFromName: () => "x", get: () => ({ fetch: async () => new Response("down", { status: 500 }) }) };
    const { id } = await made();
    expect(headersOf(drafts.get(id)!.raw!)["x-jg-track"]).toBeUndefined();
    expect(attached(drafts.get(id)!.raw!)).toEqual(bytes);
  });

  it.each([
    ["not a PDF", { ...PDF, data: Buffer.from("<html>hello</html>").toString("base64") }],
    ["not base64", { ...PDF, data: "JVBERi0x\r\n--x\r\n" }],
    ["a name that would break the header", { ...PDF, name: 'a"\r\nBcc: x@evil.test.pdf' }],
    ["too big", { ...PDF, data: "JVBERi" + "A".repeat(3_600_002) }],
  ])("refuses %s", async (_, file) => {
    expect((await call(POST, "POST", "", { ...DOC, file })).status).toBe(400);
    expect(drafts.size).toBe(0);
  });

  it("sending a quote marks it sent and moves the lead to Quoted, and the Gmail sync's copy changes nothing more", async () => {
    const stored = await seed({ stage: "Call booked" });
    const out = await send(await made());
    const now = await stored();
    expect(out).toMatchObject({ status: "sent", lead: { stage: "Quoted", rev: now.rev } });
    expect(now).toMatchObject({ stage: "Quoted", quotes: [{ no: "Q1226", sentAt: expect.any(String) }] });
    const again = applyLeadEvent(now, MAIL.to, { event: { at: iso(), kind: "replied", ref: "s1" }, mailed: DOC.subject });
    expect(again).toBe(now);
  });

  it("a retry that finds it sent puts it on the lead too, though its draft is gone", async () => {
    const stored = await seed({ stage: "Call booked" });
    const d = await made();
    await lockSend(d);
    expect((await stored()).stage).toBe("Call booked");
    expect(await send(d)).toMatchObject({ status: "sent", again: true, lead: { stage: "Quoted" } });
    expect(sends).toBe(1);
  });

  it("two screens, two drafts of one paper, the same second: one mail, and both hear it went", async () => {
    await seed({ stage: "Call booked" });
    const [a, b] = [await made(), await made()];
    const out = await Promise.all([a, b].map((d) => send({ ...d, paper: "a1:Q1226:x" })));
    expect(sends).toBe(1);
    expect(out.map((r) => r.status)).toEqual(["sent", "sent"]);
    // Another paper still goes.
    expect(await send({ ...(await made()), paper: "a1:Q1227:x" })).toMatchObject({ status: "sent" });
    expect(sends).toBe(2);
  });

  it("a first draft Gmail refused does not hold the paper back", async () => {
    const [a, b] = [await made(), await made()];
    sendMode = "refuse";
    expect((await send({ ...a, paper: "a1:Q1226:x" })).status).toBe("not-sent");
    sendMode = "ok";
    expect((await send({ ...b, paper: "a1:Q1226:x" })).status).toBe("sent");
    expect(sends).toBe(1);
  });

  it("one mail that names an old quote and the invoice moves Shot to Invoiced", async () => {
    const stored = await seed({ stage: "Shot" });
    const now = applyLeadEvent(await stored(), MAIL.to, { event: { at: iso(), kind: "replied", ref: "s9" }, mailed: "Quote Q1226 and Invoice 1226" });
    expect(now.stage).toBe("Invoiced");
  });

  it("starts no lead for someone the desk does not hold", async () => {
    const d = await made();
    const s = (await sealer(LEADS_KEY))!;
    await kv.delete(leadStoreKey(await s.id(MAIL.to)));
    expect((await send(d)).lead).toBeUndefined();
    expect(await readLead(kv as never, s, await s.id(MAIL.to))).toBeNull();
  });

  it("sending an invoice moves Shot to Invoiced", async () => {
    const stored = await seed({ stage: "Shot" });
    await send(await made({ ...DOC, subject: "Invoice 1226, portraits" }));
    expect(await stored()).toMatchObject({ stage: "Invoiced", invoices: [{ sentAt: expect.any(String) }] });
  });

  it("a second quote on a booked job, or an invoice before the shoot, moves nothing", async () => {
    const stored = await seed({ stage: "Confirmed" });
    await send(await made());
    await send(await made({ ...DOC, subject: "Invoice 1226, portraits" }));
    expect(await stored()).toMatchObject({ stage: "Confirmed", quotes: [{ sentAt: expect.any(String) }], invoices: [{ sentAt: expect.any(String) }] });
  });
});
const iso = () => new Date().toISOString();

describe("no email is ever sent twice", () => {
  it("a double tap or fast repeat taps: one email, the same answer", async () => {
    const { id } = await newDraft();
    const a = await lockSend({ id });
    const b = await lockSend({ id });
    const c = await lockSend({ id });
    expect(sends).toBe(1);
    expect(a).toMatchObject({ status: "sent" });
    expect(b).toMatchObject({ status: "sent", again: true, record: (a as { record: unknown }).record });
    expect(c).toEqual(b);
  });

  it("two tabs or two devices at the same moment: one email", async () => {
    const { id } = await newDraft();
    const out = await Promise.all([lockSend({ id }), lockSend({ id }), lockSend({ id })]);
    expect(sends).toBe(1);
    expect(out.every((r) => r.status === "sent")).toBe(true);
  });

  it("Gmail's answer dropped after sending: a retry records sent, no second email", async () => {
    const { id } = await newDraft();
    sendMode = "lost-after";
    expect(await sendDraft(store, GOOGLE_OAUTH, { id })).toMatchObject({ status: "unknown" });
    sendMode = "ok";
    // Too soon to settle: still unknown, nothing sent.
    expect(await sendDraft(store, GOOGLE_OAUTH, { id }, Date.now() + 1000)).toEqual({ status: "unknown" });
    const later = await sendDraft(store, GOOGLE_OAUTH, { id }, Date.now() + SETTLE_MS + 1);
    expect(later).toMatchObject({ status: "sent", again: true, record: { sentId: "s1" } });
    expect(sends).toBe(1);
  });

  it("a lost answer when nothing went: settled as not sent, and the next tap sends once", async () => {
    const { id } = await newDraft();
    sendMode = "lost-before";
    expect((await sendDraft(store, GOOGLE_OAUTH, { id })).status).toBe("unknown");
    sendMode = "ok";
    expect(await sendDraft(store, GOOGLE_OAUTH, { id }, Date.now() + SETTLE_MS + 1)).toEqual({ status: "not-sent" });
    expect(sends).toBe(0);
    expect((await lockSend({ id })).status).toBe("sent");
    expect(sends).toBe(1);
  });

  it("a lost answer, then the draft discarded in Gmail: gone, nothing sent", async () => {
    const { id } = await newDraft();
    sendMode = "lost-before";
    await sendDraft(store, GOOGLE_OAUTH, { id });
    drafts.delete(id);
    expect(await sendDraft(store, GOOGLE_OAUTH, { id }, Date.now() + SETTLE_MS + 1)).toEqual({ status: "gone" });
    expect(sends).toBe(0);
  });

  it("sent in Gmail first, then Send in the app: nothing sent again", async () => {
    const { id } = await newDraft();
    drafts.delete(id); // Gmail removes a draft when it sends it
    expect(await lockSend({ id })).toEqual({ status: "gone" });
    expect(sends).toBe(0);
  });

  it("edited in Gmail since the app read it: not sent from the app", async () => {
    const { id, messageId } = await newDraft();
    await call(POST, "POST", "", { ...MAIL, id, text: "Changed in Gmail" });
    expect(await lockSend({ id, messageId })).toEqual({ status: "edited" });
    expect(sends).toBe(0);
    expect(await store.get(sendKey(id))).toBeUndefined();
  });

  it("Gmail refuses the send: not sent, and the record clears for a fixed retry", async () => {
    const { id } = await newDraft();
    sendMode = "refuse";
    expect((await lockSend({ id })).status).toBe("not-sent");
    expect(await store.get(sendKey(id))).toBeNull();
    sendMode = "ok";
    expect((await lockSend({ id })).status).toBe("sent");
    expect(sends).toBe(1);
  });
});

describe("phase 2: a tracked draft", () => {
  it("carries the pixel, is noted in the lock, and reads back as drafted", async () => {
    const res = await call(POST, "POST", "", { ...MAIL, text: "Hi Ana,\n\nThe work: https://juliangigola.com/portfolio\n\nThanks," });
    const { draft } = (await res.json()) as { draft: { id: string; track: string; threadId: string } };
    const html = plain(drafts.get(draft.id)!.raw!);
    expect(html).toContain(`https://juliangigola.com/m/o/${draft.track}.`);
    expect(html).toContain(`https://juliangigola.com/m/c/${draft.track}.`);

    const read = await TRACK(new Request(`https://juliangigola.com/api/leads/track?t=${draft.track}`, { headers: admin }));
    expect(read.status).toBe(200);
    const body = (await read.json()) as { record: { draftId: string; to: string; threadId: string }; state: { state: string } };
    expect(body.record).toMatchObject({ draftId: draft.id, to: MAIL.to, threadId: draft.threadId });
    expect(body.state.state).toBe("drafted");
  });

  it("has no pixel and no record when tracking is off, and the read route is admin only", async () => {
    const { id } = await ((await call(POST, "POST", "", { ...MAIL, track: false })).json() as Promise<{ draft: { id: string } }>).then(
      (j) => j.draft,
    );
    expect(plain(drafts.get(id)!.raw!)).not.toContain("/m/");
    expect([...store.data.keys()].some((k) => k.startsWith("mail:"))).toBe(false);
    expect((await TRACK(new Request("https://juliangigola.com/api/leads/track?t=0123456789abcdef01234567"))).status).toBe(401);
  });
});

describe("phase 2: when the lock can't note a draft", () => {
  it("saves it again untracked, so no pixel or tracked link reaches a client", async () => {
    ctx.env.BOOKING_LOCK = fakeLock({ fetch: async () => Response.json({ error: "unknown op" }, { status: 400 }) });
    const res = await call(POST, "POST", "", { ...MAIL, text: "Hi Ana,\n\nhttps://juliangigola.com/portfolio\n\nThanks," });
    expect(res.status).toBe(201);
    const { draft } = (await res.json()) as { draft: { id: string; track?: string } };
    expect(drafts.size).toBe(1);
    const raw = drafts.get(draft.id)!.raw!;
    expect(plain(raw)).not.toContain("/m/");
    expect(headersOf(raw)["x-jg-track"]).toBeUndefined();
    expect(draft.track).toBeUndefined();
  });
});

describe("/api/leads/draft GET when the lock will not answer", () => {
  it("answers 503, not a draft that looks never sent", async () => {
    const d = (await (await call(POST, "POST", "", MAIL)).json()) as { draft: { id: string } };
    ctx.env.BOOKING_LOCK = fakeLock({ fetch: async () => Response.json({ error: "down" }, { status: 500 }) });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(GET, "GET", `?id=${d.draft.id}`)).status).toBe(503);
    err.mockRestore();
  });
});

describe("phase 3: Send", () => {
  const send = (headers: Record<string, string>, body: unknown) =>
    SEND(new Request("https://juliangigola.com/api/leads/send", { method: "POST", headers, body: JSON.stringify(body) }));
  const human = { "cf-access-jwt-assertion": "human" };

  it("refuses QA's service token, no sign-in, and his cookie on a post from another site: nothing sent", async () => {
    const d = await newDraft();
    const cookie = { cookie: "CF_Authorization=human" };
    expect((await send({ ...cookie, origin: "https://evil.example" }, { id: d.id, messageId: d.messageId })).status).toBe(403);
    expect((await send(cookie, { id: d.id, messageId: d.messageId })).status).toBe(403);
    expect((await send({ "cf-access-jwt-assertion": "qa" }, { id: d.id, messageId: d.messageId })).status).toBe(403);
    expect((await send({}, { id: d.id, messageId: d.messageId })).status).toBe(403);
    expect(sends).toBe(0);
  });

  it("needs the version he saw", async () => {
    const d = await newDraft();
    expect((await send(human, { id: d.id })).status).toBe(400);
    expect(sends).toBe(0);
  });

  it("sends once for his tap, however many taps arrive together, and marks the tracked email sent", async () => {
    const d = (await (await call(POST, "POST", "", MAIL)).json()) as { draft: { id: string; messageId: string; track: string } };
    const taps = await Promise.all([1, 2, 3].map(() => send(human, { id: d.draft.id, messageId: d.draft.messageId })));
    expect(taps.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(sends).toBe(1);
    const read = (await (
      await TRACK(new Request(`https://juliangigola.com/api/leads/track?t=${d.draft.track}`, { headers: admin }))
    ).json()) as {
      record: { sent?: { id: string } };
    };
    expect(read.record.sent?.id).toBe("s1");
  });

  it("sends nothing for a version edited in Gmail since", async () => {
    const d = await newDraft();
    const res = await send(human, { id: d.id, messageId: "m-old" });
    expect(await res.json()).toMatchObject({ status: "edited" });
    expect(sends).toBe(0);
  });
});
