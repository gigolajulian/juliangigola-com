import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, FakeStore, fakeLock, GOOGLE_OAUTH, TEST_ACCESS, LEADS_KEY } from "../fakes";
import { forgetToken } from "@/lib/google";
import { readLead, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent, type Lead } from "@/lib/leads/leads";
import { draftOf, paperBy, paperId } from "@/lib/leads/paper";
import { mailChanges } from "@/lib/leads/sync/gmail-sync";
import { sealer } from "@/lib/seal";
import { BookingLock } from "@/worker/booking-lock";

/* A paper sent from the desk, by its number: checked on the server, its PDF always on it, marked once whoever reads the mail
   first. Gmail is faked with the parts and attachments a real answer has. Fake people only. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
vi.mock("@/lib/admin/access", async (real) => {
  const m = await real<typeof import("@/lib/admin/access")>();
  const verifyAccess = async (token?: string) => (token === "human" ? m.ADMIN_EMAIL : null);
  return { ...m, verifyAccess, viaAccess: async (r: Request) => (await verifyAccess(m.accessToken(r))) === m.ADMIN_EMAIL && m.ownWrite(r) };
});
const { POST: DRAFT } = await import("@/app/api/leads/draft/route");
const { PATCH } = await import("@/app/api/leads/route");
const { POST: SEND } = await import("@/app/api/leads/send/route");

const TO = "ana@example.com";
const AT = "2026-12-20T20:00:00.000Z";
type Part = { filename?: string; mimeType: string; body: { attachmentId?: string }; parts?: Part[] };
type Msg = { id: string; threadId: string; labelIds: string[]; internalDate: string; raw: string };
let drafts: Map<string, Msg>;
let gone: Map<string, Msg>;
let sends: number;
let n: number;
/** What the fake does wrong: the attachment will not read, the draft will not read, the send's answer is lost, or it is lost before anything went. */
let broken: "" | "attachment" | "draft" | "answer" | "before";
let kv: FakeKV;

const text = (raw: string) => Buffer.from(raw, "base64url").toString();
const headers = (raw: string) => [...text(raw).split("\r\n\r\n")[0].matchAll(/^([\w-]+): (.*)$/gm)].map(([, name, value]) => ({ name, value }));
/** The mail as Gmail reads it back: its headers, and its parts by name. */
function view(m: Msg) {
  const name = /filename="([^"]+)"/.exec(text(m.raw))?.[1];
  const alt: Part = { mimeType: "multipart/alternative", filename: "", body: {} };
  const payload = name
    ? { mimeType: "multipart/mixed", filename: "", body: {}, parts: [alt, { mimeType: "application/pdf", filename: name, body: { attachmentId: "a1" } }] }
    : alt;
  return { ...m, raw: undefined, payload: { ...payload, headers: headers(m.raw) } };
}
const file = (raw: string) => /filename="[^"]+"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(text(raw))?.[1].replace(/\r\n/g, "");

beforeEach(async () => {
  forgetToken();
  drafts = new Map();
  gone = new Map();
  sends = n = 0;
  broken = "";
  kv = new FakeKV();
  ctx.env = {
    TEST_ACCESS,
    INBOX: kv,
    LEADS_KEY,
    GCAL_OAUTH: GOOGLE_OAUTH,
    BOOKING_SECRET: "test-booking-secret",
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: new FakeStore() }, { GCAL_OAUTH: GOOGLE_OAUTH })),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const path = new URL(url).pathname.replace("/gmail/v1/users/me", "");
    const no = () => Response.json({ error: { message: "not found" } }, { status: 404 });
    if (path.startsWith("/settings")) return Response.json({});
    if (path === "/drafts/send") {
      const d = drafts.get(body.id);
      if (!d) return no();
      if (broken === "before") throw new TypeError("network lost");
      drafts.delete(body.id);
      const sent = { ...d, id: `s${++sends}`, labelIds: ["SENT"], internalDate: String(Date.now()) };
      gone.set(sent.id, sent);
      if (broken === "answer") throw new TypeError("answer lost");
      return Response.json({ id: sent.id, threadId: sent.threadId });
    }
    if (path.includes("/attachments/")) {
      const d = [...drafts.values()].find((m) => path.startsWith(`/messages/${m.id}/`));
      if (broken === "attachment" || !d) return Response.json({ error: { message: "down" } }, { status: 500 });
      return Response.json({ size: 1, data: Buffer.from(file(d.raw)!, "base64").toString("base64url") });
    }
    if (path === "/drafts" && method === "POST") {
      const id = `d${++n}`;
      drafts.set(id, { id: `m${n}`, threadId: `t${n}`, labelIds: ["DRAFT"], internalDate: String(Date.now()), raw: body.message.raw });
      return Response.json({ id, message: { id: `m${n}`, threadId: `t${n}` } });
    }
    const id = /^\/drafts\/([^/]+)$/.exec(path)?.[1];
    if (id) {
      const d = drafts.get(id);
      if (!d) return no();
      if (method === "PUT") drafts.set(id, { ...d, id: `m${++n}`, raw: body.message.raw });
      else if (broken === "draft") return Response.json({ error: { message: "down" } }, { status: 500 });
      return Response.json({ id, message: view(drafts.get(id)!) });
    }
    const m = gone.get(/^\/messages\/([^/]+)$/.exec(path)?.[1] ?? "");
    if (m) return Response.json(view(m));
    const thread = /^\/threads\/(.+)$/.exec(path)?.[1];
    return thread ? Response.json({ messages: [...gone.values()].filter((x) => x.threadId === thread) }) : no();
  });
});

const post = async (route: (r: Request) => Promise<Response>, body: unknown) => {
  const res = await route(new Request("https://juliangigola.com/api/leads/x", { method: "POST", headers: { "cf-access-jwt-assertion": "human" }, body: JSON.stringify(body) }));
  return { code: res.status, ...((await res.json()) as { status?: string; error?: string; again?: boolean; lead?: Lead; draft: { id: string; messageId: string } }) };
};
/** Bytes with every value in them, so a wrong base64 on the way back would show. */
const PDF = { name: "INVOICE 1226 - ANA.pdf", data: Buffer.from([...Buffer.from("%PDF-1.4\n"), ...Array.from({ length: 1000 }, (_, i) => (i * 251) % 256)]).toString("base64") };
/** A subject with none of the words, so only the number can mark it. */
const MAIL = { to: TO, subject: "For Friday", text: "Hi Ana,\n\nHere it is.", paper: "1226", file: PDF };
const make = async (o: object = {}) => (await post(DRAFT, { ...MAIL, ...o })).draft;
const seal = async () => (await sealer(LEADS_KEY))!;
const stored = async () => (await readLead(kv as never, await seal(), await (await seal()).id(TO)))!;
async function seed(o: Partial<Lead> = {}) {
  const s = await seal();
  const doc = (no: string) => ({ no, date: "2026-12-20", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0, at: AT });
  const l = { email: TO, name: "Ana", stage: "Shot", stageAt: AT, firstAt: AT, lastAt: AT, unread: false, events: [], quotes: [doc("Q1226")], invoices: [doc("1226"), doc("1226-2")], ...o } as Lead;
  await writeLead(kv as never, s, await s.id(TO), l);
}
const send = (d: { id: string; messageId: string }, o: object = { no: "1226" }) => post(SEND, { id: d.id, messageId: d.messageId, ...o });
/** The mail that went out, as the Gmail sync reads it ten minutes later. */
const synced = async (l: Lead, id = "s1") => mailChanges(view(gone.get(id)!) as never).reduce((x, { email, c }) => applyLeadEvent(x, email, c), l);
const lines = (l: Lead) => l.events.map((e) => `${e.kind} ${e.note}`);

describe("a send by number", () => {
  it("marks that paper alone, moves the stage once, and the sync adds nothing", async () => {
    await seed();
    const out = await send(await make());
    const now = await stored();
    expect(out).toMatchObject({ code: 200, status: "sent", lead: { stage: "Invoiced", rev: now.rev } });
    expect(now.invoices!.map((i) => !!i.sentAt)).toEqual([true, false]);
    expect(now.quotes![0].sentAt).toBeUndefined();
    expect(lines(now)).toEqual(["drafted For Friday", "replied For Friday", "invoice 1226 sent", "stage Invoiced"]);
    expect(await synced(now)).toBe(now);
  });

  it("the sync reads it before the desk's answer is written: marked once all the same", async () => {
    await seed();
    const d = await make();
    broken = "answer";
    expect(await send(d)).toMatchObject({ code: 202, status: "unknown" });
    const s = await seal();
    await writeLead(kv as never, s, await s.id(TO), await synced(await stored()));
    broken = "";
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3 * 60_000);
    expect(await send(d)).toMatchObject({ status: "sent", again: true });
    vi.restoreAllMocks();
    expect(sends).toBe(1);
    const now = await stored();
    expect(lines(now).filter((x) => /sent|Invoiced/.test(x))).toEqual(["invoice 1226 sent", "stage Invoiced"]);
    expect(lines(now).filter((x) => x.startsWith("replied"))).toHaveLength(1);
  });

  it("a retry after it went, though the paper now reads as sent, hears that it went", async () => {
    await seed();
    const d = await make();
    await send(d);
    expect(await send(d)).toMatchObject({ code: 200, status: "sent", again: true });
    expect(await send({ ...d, messageId: "none" })).toMatchObject({ status: "sent", again: true });
    expect(sends).toBe(1);
  });

  it("a send not settled yet is not called stopped, though the paper was paid since", async () => {
    await seed();
    const d = await make();
    broken = "before";
    expect(await send(d)).toMatchObject({ status: "unknown" });
    const l = await stored();
    await seed({ events: l.events, invoices: [{ ...l.invoices![0], paidAt: AT }] });
    expect(await send(d)).toMatchObject({ code: 202, status: "unknown" });
    expect(sends).toBe(0);
  });

  it("an earlier try settled meanwhile as not sent does not let a paid paper go", async () => {
    await seed();
    const d = await make();
    broken = "before";
    await send(d);
    broken = "";
    const l = await stored();
    await seed({ events: l.events, invoices: [{ ...l.invoices![0], paidAt: AT }] });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3 * 60_000);
    const both = await Promise.all([send(d), send(d)]);
    vi.restoreAllMocks();
    expect(both.map((r) => [r.code, r.status])).toEqual([[409, "stopped"], [409, "stopped"]]);
    expect(sends).toBe(0);
  });

  it("asking after an earlier try sends nothing, and hears about the draft, not the paper", async () => {
    await seed();
    expect(await send({ ...(await make({ file: undefined })), messageId: "none" })).toMatchObject({ status: "edited" });
    expect(sends).toBe(0);
  });

  it.each([
    ["not on the lead it is addressed to", {}, { no: "1227" }, "not-sent", /^Invoice 1227 is not on the lead/],
    ["another paper that had this number", {}, { no: "1226", paper: "x:1226:2026-12-01" }, "not-sent", /^Invoice 1226 is not on the lead/],
    ["sent already, by a mail this lock never saw", { invoices: [{ no: "1226", at: AT, date: "2026-12-20", lines: [], paid: 0, sentAt: AT }] }, undefined, "stopped", /already sent/],
    ["canceled", { invoices: [{ no: "1226", at: AT, date: "2026-12-20", lines: [{ desc: "P", qty: 1, rate: 6 }], paid: 0, canceledAt: AT }] }, undefined, "stopped", /is canceled/],
    ["paid", { invoices: [{ no: "1226", at: AT, date: "2026-12-20", lines: [{ desc: "P", qty: 1, rate: 6 }], paid: 0, paidAt: AT }] }, undefined, "stopped", /is paid/],
  ])("sends nothing for a paper %s", async (_, o, body, status, say) => {
    await seed(o as Partial<Lead>);
    const out = await send(await make(), body);
    expect(out).toMatchObject({ code: 409, status, error: expect.stringMatching(say) });
    expect(sends).toBe(0);
  });

  it("sends nothing to an address the desk does not hold, or when the draft cannot be read", async () => {
    await seed();
    expect(await send(await make({ to: "sam@example.com" }))).toMatchObject({ code: 409, status: "not-sent" });
    const d = await make();
    broken = "draft";
    for (const body of [undefined, {}]) expect(await send(d, body)).toMatchObject({ code: 503, status: "unknown" });
    expect(sends).toBe(0);
  });

  it("two screens, two drafts, the same second: one mail", async () => {
    await seed();
    const l = await stored();
    const paper = paperId(await (await seal()).id(TO), paperBy(l, "1226")!);
    const out = await Promise.all([await make(), await make()].map((d) => send(d, { no: "1226", paper })));
    expect(sends).toBe(1);
    expect(out.every((r) => r.status === "sent" || r.status === "stopped")).toBe(true);
  });
});

describe("the PDF stays on it", () => {
  it("an edit from any other part of the desk keeps it byte for byte, and that mail still marks the paper", async () => {
    await seed();
    const { id } = await make();
    const d = (await post(DRAFT, { to: TO, subject: "Hello again", text: "New words.", id })).draft;
    expect(text(drafts.get(id)!.raw)).toContain('filename="INVOICE 1226 - ANA.pdf"');
    expect(file(drafts.get(id)!.raw)).toBe(PDF.data);
    expect(await send(d, {})).toMatchObject({ status: "sent" });
    expect((await stored()).invoices!.map((i) => !!i.sentAt)).toEqual([true, false]);
  });

  it("a PDF that cannot be read back stops the edit, and the draft is as it was", async () => {
    await seed();
    const { id } = await make();
    const was = drafts.get(id);
    broken = "attachment";
    expect((await post(DRAFT, { to: TO, subject: "Hello", text: "New words.", id })).code).toBe(502);
    expect(drafts.get(id)).toBe(was);
  });

  it("a paper's mail without one is refused and says why, named by the desk or known by its draft", async () => {
    await seed();
    const d = await make({ file: undefined });
    for (const body of [{ no: "1226" }, {}]) expect(await send(d, body)).toMatchObject({ code: 409, status: "not-sent", error: expect.stringMatching(/^The PDF of invoice 1226 is not on this mail/) });
    expect(sends).toBe(0);
  });
});

describe("an ordinary mail", () => {
  it("goes with no PDF, and one that only names a paper marks nothing, here or in the sync", async () => {
    await seed();
    expect(await send(await make({ paper: undefined, file: undefined }), {})).toMatchObject({ status: "sent" });
    expect(await send(await make({ paper: undefined, file: undefined, subject: "Re: Invoice 1226" }), {})).toMatchObject({ status: "sent" });
    const now = await synced(await stored(), "s2");
    expect([now.stage, now.invoices!.some((i) => i.sentAt)]).toEqual(["Shot", false]);
  });

  it("that named a paper is never taken for that paper's own mail, so the paper is not called sent", async () => {
    await seed();
    const d = await make({ paper: undefined, file: undefined, subject: "Re: Invoice 1226" });
    expect(draftOf(await stored(), paperBy(await stored(), "1226")!)).toBeUndefined();
    await send(d, {});
    await send({ ...d, messageId: "none" });
    const now = await stored();
    expect([now.stage, now.invoices!.some((i) => i.sentAt)]).toEqual(["Shot", false]);
  });

  it("one sent from Gmail itself still marks it by its words", async () => {
    await seed();
    const { id } = await make();
    gone.set("s1", { ...drafts.get(id)!, id: "s1", labelIds: ["SENT"] });
    expect((await synced(await stored())).invoices!.map((i) => !!i.sentAt)).toEqual([true, false]);
  });

  it("from a desk tab open since before this, with the PDF and the words but no number, marks it", async () => {
    await seed();
    expect(await send(await make({ paper: undefined, subject: "Invoice 1226, portraits" }), {})).toMatchObject({ lead: { stage: "Invoiced" } });
  });
});

describe("a paper changed on the desk", () => {
  const photo = "invoice-photo:" + "0".repeat(32);
  const page = (rate: number) => ({ date: "2026-11-20", paid: 0, lines: [{ desc: "Portraits", qty: 1, rate }], b: { due: "2099-01-01", photo, crop: { x: 0.5, y: 0.5, z: 1 }, tone: "dark", to: { name: "Ana" }, project: "Ana", note: [] } });
  const patch = async (body: object) => {
    const res = await PATCH(new Request("https://juliangigola.com/api/leads", { method: "PATCH", headers: { "cf-access-jwt-assertion": "human" }, body: JSON.stringify({ id: await (await seal()).id(TO), ...body }) }));
    return { code: res.status, ...((await res.json()) as { error?: string; lead?: Lead }) };
  };

  it("keeps its number, and the draft with the old page only goes from the client's page", async () => {
    await seed();
    const d = await make();
    await new Promise((r) => setTimeout(r, 5));
    expect((await patch({ paperEdit: { no: "1226", page: { ...page(550), no: "9999" } } })).lead!.invoices!.map((i) => i.no)).toEqual(["1226", "1226-2"]);
    expect(await send(d, {})).toMatchObject({ code: 409, error: expect.stringMatching(/^Invoice 1226 changed after this mail/) });
    expect(sends).toBe(0);
    expect(await send(d)).toMatchObject({ status: "sent" });
  });

  it("is not changed while its send has no answer", async () => {
    await seed();
    const d = await make();
    broken = "answer";
    expect(await send(d)).toMatchObject({ status: "unknown" });
    expect(await patch({ paperEdit: { no: "1226", page: page(550) } })).toMatchObject({ code: 409, error: expect.stringMatching(/no answer yet/) });
    expect((await stored()).invoices![0].lines[0].rate).toBe(600);
  });

  it("a canceled one takes no payment until it is restored", async () => {
    await seed();
    expect(await patch({ invoiceCancel: { no: "1226", what: "cancel" } })).toMatchObject({ code: 200 });
    expect(await patch({ payment: { amount: 50, date: "2026-12-20", method: "Zelle", invoice: "1226" } })).toMatchObject({ code: 409, error: "Invoice 1226 is canceled. Restore it first." });
    expect(await patch({ invoicePaid: { no: "1226", paid: true } })).toMatchObject({ code: 409 });
    expect((await patch({ invoiceCancel: { no: "1226", what: "restore" } })).lead!.invoices![0]).toEqual({ no: "1226", date: "2026-12-20", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0, at: AT });
    expect(await patch({ invoiceCancel: { no: "1226", what: "burn" } })).toMatchObject({ code: 400 });
  });

  it("a new quote replaces this job's older one, not an earlier job's", async () => {
    const old = { no: "Q0626", date: "2026-06-01", lines: [{ desc: "Portraits", qty: 1, rate: 500 }], paid: 0, at: "2026-06-01T20:00:00.000Z" };
    const now = { ...old, no: "Q1226", at: AT };
    await seed({ stage: "Replied", quotes: [old, now], events: [{ at: "2026-05-01T20:00:00.000Z", kind: "inquiry", ref: "a" }, { at: "2026-07-01T20:00:00.000Z", kind: "stage", note: "Delivered" }, { at: "2026-12-19T20:00:00.000Z", kind: "inquiry", ref: "b" }] });
    const { lead } = await patch({ quoteDoc: page(500) });
    expect(lead!.quotes!.map((q) => q.replacedBy)).toEqual([undefined, lead!.quotes!.at(-1)!.no, undefined]);
  });

  it("changed on another screen after its page was made: the old page does not go", async () => {
    await seed();
    const d = await make();
    const { lead } = await patch({ paperEdit: { no: "1226", page: page(550) } });
    expect(await send(d, { no: "1226", edited: "" })).toMatchObject({ code: 409, error: expect.stringMatching(/was changed a moment ago/) });
    expect(sends).toBe(0);
    expect(await send(d, { no: "1226", edited: lead!.invoices![0].editedAt })).toMatchObject({ status: "sent" });
  });

  it("is not canceled while its send has no answer, and is once that is settled", async () => {
    await seed();
    const d = await make();
    broken = "answer";
    await send(d);
    const cancel = { invoiceCancel: { no: "1226", what: "cancel" } };
    expect(await patch(cancel)).toMatchObject({ code: 409, error: expect.stringMatching(/can't be canceled yet/) });
    broken = "";
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3 * 60_000);
    expect(await send(d)).toMatchObject({ status: "sent" });
    vi.restoreAllMocks();
    expect((await patch(cancel)).lead!.invoices![0].canceledAt).toBeTruthy();
  });
});
