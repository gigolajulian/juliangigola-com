import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as gmail } from "@/app/api/leads/gmail/route";
import { POST as backfill } from "@/app/api/leads/reply/route";
import { forgetToken } from "@/lib/google";
import { CURSOR } from "@/lib/leads/sync/gmail-sync";
import { saveDraft } from "@/lib/leads/reply/draft";
import { backfillSent, BACKFILL_RESERVE, importTone, ingestMail, mailText, replyDesk, resortOpen, sortMail, type FullMsg } from "@/lib/leads/reply/ingest";
import { addMail, NEURON_CAP, personRows, spend } from "@/lib/leads/reply/store";
import { buryLead, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent } from "@/lib/leads/leads";
import { subjectExport } from "@/lib/admin/subject-export";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY } from "../fakes";
import { d1 } from "./mail-d1";

/* The reply desk's inbox (lib/leads/reply/ingest.ts): off by default, sorts and seals mail in, learns from his replies. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const SECRET = "worker-key-for-tests";
const OAUTH = JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r" });
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_");

/** A fake Workers AI: the sorter answers `category`, the embedder a fixed vector. Counts calls. */
function fakeAi(category = "wedding") {
  const calls: string[] = [];
  return {
    calls,
    run: async (model: string) => (calls.push(model), model.includes("bge") ? { data: [[1, 0, 0]] } : { response: category }),
  };
}

const msg = (id: string, from: string, text: string, o: Partial<FullMsg> = {}, extra: { name: string; value: string }[] = []): FullMsg => ({
  id,
  threadId: "t1",
  labelIds: ["INBOX"],
  internalDate: String(Date.UTC(2026, 11, 1)),
  payload: {
    mimeType: "multipart/alternative",
    headers: [{ name: "From", value: from }, { name: "Subject", value: "Napa wedding" }, ...extra],
    parts: [{ mimeType: "text/plain", body: { data: b64(text) } }],
  },
  ...o,
});

let db: ReturnType<typeof d1>;
let kv: FakeKV;
const s = () => sealer(LEADS_KEY)!;
beforeEach(() => {
  forgetToken();
  db = d1();
  kv = new FakeKV();
});
afterEach(() => vi.unstubAllGlobals());

describe("mailText", () => {
  it("takes the plain part, drops the quoted thread and > lines", () => {
    const t = mailText({ mimeType: "text/plain", body: { data: b64("Sounds good.\n\nOn Mon, Dec 1, Sofia wrote:\n> old words") } });
    expect(t).toBe("Sounds good.");
  });
  it("falls back to HTML as text", () => {
    expect(mailText({ mimeType: "text/html", body: { data: b64("<p>Hi&nbsp;there</p><style>x{}</style>") } })).toBe("Hi there");
  });
});

describe("the flag", () => {
  it("is off unless REPLY_DESK is 1 and both bindings are there", () => {
    expect(replyDesk({ MAIL_DB: db, AI: fakeAi() })).toBeNull();
    expect(replyDesk({ REPLY_DESK: "0", MAIL_DB: db, AI: fakeAi() })).toBeNull();
    expect(replyDesk({ REPLY_DESK: "1", AI: fakeAi() })).toBeNull();
    expect(replyDesk({ REPLY_DESK: "1", MAIL_DB: db, AI: fakeAi() })).not.toBeNull();
  });

  it("files a stranger the model calls client as other", async () => {
    const mail = { from: "a@b.com", subject: "Headshots", text: "Team headshots?" };
    expect(await sortMail({ db, ai: fakeAi("client") }, mail, false)).toBe("other");
    expect(await sortMail({ db, ai: fakeAi("client") }, mail, true)).toBe("client");
  });

  it("off: the Gmail sync asks for no bodies and touches neither D1 nor AI", async () => {
    const ai = fakeAi();
    ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH, MAIL_DB: db, AI: ai };
    await kv.put(CURSOR, "100");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
      if (url.includes("/history")) return Response.json({ history: [{ id: "101", messagesAdded: [{ message: { id: "m1" } }] }], historyId: "101" });
      return Response.json(msg("m1", "Sofia <sofia@example.com>", "We are getting married"));
    });
    expect((await gmail(new Request("https://x/api/leads/gmail", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }))).status).toBe(200);
    expect(urls.find((u) => u.includes("/messages/m1"))).not.toMatch(/body/);
    expect(ai.calls).toEqual([]);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM mail").get()).toEqual({ n: 0 });
    expect(await (await backfill(new Request("https://x/api/leads/reply", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }))).json()).toEqual({ off: true });
  });

  it("on: the sync reads the body and stores the mail sealed", async () => {
    const ai = fakeAi();
    ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH, MAIL_DB: db, AI: ai, REPLY_DESK: "1" };
    await kv.put(CURSOR, "100");
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("oauth2")
        ? Response.json({ access_token: "t", expires_in: 3600 })
        : url.includes("/history")
          ? Response.json({ history: [{ id: "101", messagesAdded: [{ message: { id: "m1" } }] }], historyId: "101" })
          : Response.json(msg("m1", "Sofia <sofia@example.com>", "We are getting married")),
    );
    expect((await gmail(new Request("https://x/api/leads/gmail", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }))).status).toBe(200);
    const rows = db.raw.prepare("SELECT * FROM mail").all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ category: "wedding", state: "new" });
    expect(JSON.stringify(rows)).not.toMatch(/sofia|married|Napa/i);
  });
});

describe("ingestMail", () => {
  const on = (ai = fakeAi()) => ({ db, ai });
  const never = async () => false;

  it("skips bulk mail and his own domain, and stores a repeat once", async () => {
    const d = on();
    await ingestMail(d, await s(), msg("n1", "Shop <news@shop.com>", "Sale", {}, [{ name: "List-Unsubscribe", value: "<x>" }]), never);
    await ingestMail(d, await s(), msg("o1", "book@juliangigola.com", "Reminder"), never);
    await ingestMail(d, await s(), msg("o2", "Site <enquiries@notifications.juliangigola.com>", "New booking"), never);
    await ingestMail(d, await s(), msg("m1", "sofia@example.com", "Hi"), never);
    await ingestMail(d, await s(), msg("m1", "sofia@example.com", "Hi"), never);
    expect(db.raw.prepare("SELECT id FROM mail").all()).toEqual([{ id: "m1" }]);
    expect(d.ai.calls).toHaveLength(1);
  });

  it("files a vendor pitch as not a lead", async () => {
    await ingestMail(on(fakeAi("vendor")), await s(), msg("v1", "seo@agency.biz", "Rank #1"), never);
    expect(db.raw.prepare("SELECT state FROM mail").get()).toEqual({ state: "not_lead" });
  });

  it("past the cap, or when the model throws, still stores the mail as other", async () => {
    await spend(db, NEURON_CAP);
    await ingestMail(on(), await s(), msg("c1", "a@example.com", "Hi"), never);
    const broken = { db, ai: { run: async () => Promise.reject(new Error("down")) } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.raw.exec("DELETE FROM meter");
    await ingestMail(broken, await s(), msg("c2", "b@example.com", "Hi"), never);
    expect(db.raw.prepare("SELECT id, category FROM mail ORDER BY id").all()).toEqual([
      { id: "c1", category: "other" },
      { id: "c2", category: "other" },
    ]);
  });

  it("his reply in the thread marks the mail replied and becomes a sealed example", async () => {
    const d = on();
    await ingestMail(d, await s(), msg("m1", "sofia@example.com", "Do you shoot in Napa?"), never);
    const sent = msg("r1", "Julian <hello@juliangigola.com>", "Yes, Napa works.\n\nOn Mon Sofia wrote:\n> Do you", {
      labelIds: ["SENT"],
      internalDate: String(Date.UTC(2026, 11, 2)),
    });
    await ingestMail(d, await s(), sent, never);
    expect(db.raw.prepare("SELECT state FROM mail").get()).toEqual({ state: "replied" });
    const ex = db.raw.prepare("SELECT id, source, category FROM examples").all();
    expect(ex).toEqual([{ id: "r1", source: "hello", category: "wedding" }]);
    expect(JSON.stringify(db.raw.prepare("SELECT * FROM examples").all())).not.toMatch(/Napa/);
    // A second reply with nothing new from them learns nothing more, and a not-a-lead row is never paired.
    await ingestMail(d, await s(), { ...sent, id: "r2", internalDate: String(Date.UTC(2026, 11, 3)) }, never);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM examples").get()).toEqual({ n: 1 });
    const { examples } = await personRows(db, await s(), await (await s()).id("sofia@example.com"));
    expect(examples[0]).toMatchObject({ incoming: "Do you shoot in Napa?", reply: "Yes, Napa works." });
  });

  it("learns his reply to a forwarded booking email even at the day's cap, since it can only be learned once", async () => {
    const d = on(fakeAi("other"));
    const fwd = "Can you also do a styled shoot after the digitals? What would both cost?\n\n---------- Forwarded message ---------\nFrom: Julian Gigola <book@juliangigola.com>\nSubject: Booked: Studio digitals\n\nYou're in.";
    await ingestMail(d, await s(), msg("f1", "Rae <rae@example.com>", fwd, {}, [{ name: "Subject", value: "Fwd: Booked: Studio digitals" }]), never);
    await spend(db, NEURON_CAP);
    await ingestMail(d, await s(), msg("f2", "hello@juliangigola.com", "Hi Rae,\n\nOption 1 · Digitals + Model test", { labelIds: ["SENT"], internalDate: String(Date.UTC(2026, 11, 2)) }), never);
    expect(db.raw.prepare("SELECT state FROM mail").get()).toEqual({ state: "replied" });
    const { examples } = await personRows(db, await s(), await (await s()).id("rae@example.com"));
    expect(examples).toHaveLength(1);
    expect(examples[0].incoming).toMatch(/^Can you also do a styled shoot/);
    expect(examples[0].incoming).not.toMatch(/You're in/);
  });
});

describe("resortOpen", () => {
  const never = async () => false;
  const open = async (id: string, from: string, category: "brand" | "wedding", state: "new" | "replied" = "new") =>
    addMail(db, await s(), { id, thread: `t${id}`, person: `p${id}`, category, state, received: 1000 }, { from, subject: "Hi", text: "I am a film student, can I assist?" });
  const row = (id: string) => db.raw.prepare("SELECT category, state, draft IS NOT NULL AS has FROM mail WHERE id = ?").get(id);

  async function seed() {
    const seal = await s();
    await open("a", "ana@example.com", "brand");
    await saveDraft(db, seal, "a", { text: "Hi Ana, a quote is attached.", learned: [], template: false });
    await open("b", "ben@example.com", "brand");
    await saveDraft(db, seal, "b", { text: "Hi Ben.", learned: [], template: false, gmail: { id: "g1", messageId: "m1" } } as never);
    await open("c", "enquiries@notifications.juliangigola.com", "wedding");
    await open("d", "businessprofile-noreply@google.com", "wedding");
    await open("e", "eve@example.com", "brand", "replied");
  }

  it("moves a brand row to collab and clears its unsaved draft, keeps a draft already in Gmail, files own and no-reply mail", async () => {
    await seed();
    const ai = fakeAi("collab");
    expect(await resortOpen({ db, ai }, await s(), never)).toBe(4);
    expect(row("a")).toEqual({ category: "collab", state: "new", has: 0 });
    expect(row("b")).toEqual({ category: "collab", state: "drafted", has: 1 });
    expect(row("c")).toMatchObject({ state: "not_lead" });
    expect(row("d")).toMatchObject({ state: "not_lead" });
    expect(row("e")).toEqual({ category: "brand", state: "replied", has: 0 });
    expect(ai.calls).toHaveLength(2);
    expect(db.raw.prepare("SELECT value FROM cursor WHERE job = 'resort:v1'").get()).toEqual({ value: "done" });
  });

  it("does nothing the second time", async () => {
    await seed();
    await resortOpen({ db, ai: fakeAi("collab") }, await s(), never);
    const ai = fakeAi("wedding");
    expect(await resortOpen({ db, ai }, await s(), never)).toBe(0);
    expect(ai.calls).toEqual([]);
    expect(row("a")).toMatchObject({ category: "collab" });
  });

  it("waits, not done, when the day's cap cannot cover every row", async () => {
    await seed();
    await spend(db, NEURON_CAP - 5);
    const ai = fakeAi("collab");
    expect(await resortOpen({ db, ai }, await s(), never)).toBe(0);
    expect(ai.calls).toEqual([]);
    expect(row("a")).toMatchObject({ category: "brand" });
    expect(db.raw.prepare("SELECT value FROM cursor WHERE job = 'resort:v1'").get()).toBeUndefined();
  });
});

describe("backfillSent", () => {
  const thread = {
    messages: [
      msg("in1", "Dan <dan@example.com>", "Team headshots in January?"),
      msg("out1", "hello@juliangigola.com", "Yes, on site works.", { labelIds: ["SENT"] }),
    ],
  };

  it("pairs each sent reply with the mail before it, then marks itself done", async () => {
    const urls: string[] = [];
    const get = async <T,>(url: string) => {
      urls.push(url);
      return (url.includes("/threads/") ? thread : { messages: [{ id: "out1", threadId: "t1" }] }) as T;
    };
    expect(await backfillSent({ db, ai: fakeAi("portrait") }, await s(), get)).toBe(1);
    expect(decodeURIComponent(urls[0])).toContain("in:sent newer_than:3y");
    expect(db.raw.prepare("SELECT value FROM cursor").get()).toEqual({ value: "done" });
    expect(await backfillSent({ db, ai: fakeAi() }, await s(), get)).toBe(0);
    expect(urls).toHaveLength(2);
  });

  it("stops short of the cap, leaving live mail its reserve, without moving the cursor", async () => {
    await spend(db, NEURON_CAP - BACKFILL_RESERVE);
    const get = async <T,>(url: string) => (url.includes("/threads/") ? thread : { messages: [{ id: "out1", threadId: "t1" }], nextPageToken: "p2" }) as T;
    expect(await backfillSent({ db, ai: fakeAi() }, await s(), get)).toBe(0);
    expect(db.raw.prepare("SELECT value FROM cursor").get()).toBeUndefined();
  });

  it("skips a message whose model call fails and still moves on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const get = async <T,>(url: string) => (url.includes("/threads/") ? thread : { messages: [{ id: "out1", threadId: "t1" }], nextPageToken: "p2" }) as T;
    expect(await backfillSent({ db, ai: { run: async () => Promise.reject(new Error("down")) } }, await s(), get)).toBe(0);
    expect(db.raw.prepare("SELECT value FROM cursor").get()).toEqual({ value: "p2" });
  });
});

describe("importTone", () => {
  it("keeps his iCloud replies as tone examples with no person, once", async () => {
    const rows = [{ year: "2019", subject: "Re: shoot", text: "Sounds good, see you Saturday." }, { text: "" }];
    expect(await importTone({ db, ai: fakeAi("other") }, await s(), rows)).toBe(1);
    expect(await importTone({ db, ai: fakeAi("other") }, await s(), rows)).toBe(0);
    expect(db.raw.prepare("SELECT source, person, at FROM examples").get()).toEqual({ source: "icloud", person: null, at: Date.UTC(2019, 6, 1) });
  });
});

describe("delete and export", () => {
  it("deleting a lead for good clears their reply desk rows and their people's; export lists them", async () => {
    const seal = await s();
    const id = await seal.id("sofia@example.com");
    await writeLead(kv as never, seal, id, {
      ...applyLeadEvent(null, "sofia@example.com", { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } }),
      people: [{ name: "Ana", email: "ana@agency.com" }],
    });
    const d = { db, ai: fakeAi() };
    await ingestMail(d, seal, msg("m1", "sofia@example.com", "Hi"), async () => true);
    await ingestMail(d, seal, msg("m2", "ana@agency.com", "Shot list", { threadId: "t2" }), async () => true);
    await ingestMail(d, seal, msg("m3", "other@example.com", "Hello", { threadId: "t3" }), async () => false);
    const x = await subjectExport(kv as never, seal, "sofia@example.com", new Date(), db);
    expect(x.replyDesk?.mail.map((m) => m.id)).toEqual(["m1"]);
    await buryLead(kv as never, seal, id, db);
    expect(db.raw.prepare("SELECT id FROM mail").all()).toEqual([{ id: "m3" }]);
  });
});
