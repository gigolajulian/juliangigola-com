import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, FakeStore, fakeLock, GOOGLE_OAUTH, TEST_ACCESS, LEADS_KEY } from "../fakes";
import { forgetToken } from "@/lib/google";
import { sealer } from "@/lib/seal";
import { forgetSignature } from "@/lib/leads/mail/build";
import { DRAFT_MODEL } from "@/lib/leads/reply/draft";
import { addMail } from "@/lib/leads/reply/store";
import { writeLead } from "@/lib/leads/lead-store";
import { putOwn } from "@/lib/leads/own-store";
import { BookingLock } from "@/worker/booking-lock";
import { d1 } from "./mail-d1";

/* Reply desk step 4: /api/leads/desk. D1 is node:sqlite with the real migration, Gmail is faked in memory, and
   `sends` counts every call to drafts/send: the count of emails that would have gone out. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
// "human" is Julian's own sign-in, "qa" QA's service token; the real check is in tests/lib/admin/access.test.ts.
vi.mock("@/lib/admin/access", async (real) => {
  const m = await real<typeof import("@/lib/admin/access")>();
  const verifyAccess = async (token?: string) => (token === "human" ? m.ADMIN_EMAIL : token === "qa" ? m.SERVICE : null);
  return { ...m, verifyAccess, viaAccess: async (r: Request) => !!(await verifyAccess(m.accessToken(r))) };
});
const { GET, POST } = await import("@/app/api/leads/desk/route");

const ME = "me@example.com";
let db: ReturnType<typeof d1>;
let raws: string[];
let sends: number;
let gmailCalls: number;
let aiCalls: string[];
let told: string;

const decode = (raw: string) => {
  const b = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
  return out.replace(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g, (_, p: string) =>
    new TextDecoder().decode(Uint8Array.from(atob(p.replace(/\r\n/g, "")), (c) => c.charCodeAt(0))),
  );
};

beforeEach(async () => {
  forgetToken();
  forgetSignature();
  db = d1();
  raws = [];
  sends = 0;
  gmailCalls = 0;
  aiCalls = [];
  told = "";
  const drafts = new Map<string, { id: string; threadId: string; raw: string }>();
  let n = 0;
  ctx.env = {
    TEST_ACCESS,
    INBOX: new FakeKV(),
    LEADS_KEY,
    ADMIN_EMAILS: ME,
    GCAL_OAUTH: GOOGLE_OAUTH,
    REPLY_DESK: "1",
    MAIL_DB: db,
    AI: {
      run: async (model: string, input: unknown) => {
        aiCalls.push(model);
        told += JSON.stringify(input);
        return model === DRAFT_MODEL ? { response: "Hi Sam,\n\nThanks for reaching out. The session is $900.\n\nBest," } : { data: [[1, 0]] };
      },
    },
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: new FakeStore() }, { GCAL_OAUTH: GOOGLE_OAUTH })),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    gmailCalls++;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const path = new URL(url).pathname.replace("/gmail/v1/users/me", "");
    if (path.startsWith("/settings/sendAs/")) return Response.json({ signature: "<div>SIG-LIVE</div>" });
    if (path.startsWith("/messages/"))
      return Response.json({ id: "g1", threadId: "t1", payload: { headers: [{ name: "Message-ID", value: "<in@example.com>" }] } });
    if (path === "/drafts" && method === "POST") {
      const id = `d${++n}`;
      drafts.set(id, { id: `m${n}`, threadId: body.message.threadId ?? "tx", raw: body.message.raw });
      return Response.json({ id, message: { id: `m${n}`, threadId: "t1" } });
    }
    if (path === "/drafts/send") {
      const d = drafts.get(body.id)!;
      sends++;
      raws.push(d.raw);
      drafts.delete(body.id);
      return Response.json({ id: `s${sends}`, threadId: d.threadId });
    }
    const draft = /^\/drafts\/([^/]+)$/.exec(path)?.[1];
    if (draft) {
      const d = drafts.get(draft);
      if (!d) return Response.json({ error: { message: "Requested entity was not found." } }, { status: 404 });
      if (method === "PUT") {
        const next = { ...d, id: `m${++n}`, raw: body.message.raw };
        drafts.set(draft, next);
        return Response.json({ id: draft, message: { id: next.id, threadId: d.threadId } });
      }
      return Response.json({ id: draft, message: { id: d.id, threadId: d.threadId, payload: { headers: [] } } });
    }
    return Response.json({ error: { message: "not faked" } }, { status: 404 });
  });
  const s = await sealer(LEADS_KEY)!;
  const add = (id: string, from: string, category: "portrait" | "vendor") =>
    addMail(db, s, { id, thread: "t1", person: `p-${id}`, category, state: "new", received: Date.now() }, { from, name: "Sam Lee", subject: "A portrait session", text: "Could we shoot in March?" });
  await add("g1", ME, "portrait");
  await add("g2", "stranger@example.com", "portrait");
  await add("g3", "sales@vendor.test", "vendor");
});

const req = (method: string, body?: unknown, token = "human") =>
  new Request("https://juliangigola.com/api/leads/desk", {
    method,
    headers: { "cf-access-jwt-assertion": token, origin: "https://juliangigola.com", "sec-fetch-site": "same-origin" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const state = (id: string) => (db.raw.prepare("SELECT state FROM mail WHERE id = ?").get(id) as { state: string }).state;

describe("/api/leads/desk", () => {
  it("tells a draft the extra photo price of the client who wrote, and a stranger the new one", async () => {
    const s = await sealer(LEADS_KEY)!;
    const from = "maya@example.com";
    const kv = ctx.env.INBOX as FakeKV;
    const at = "2026-11-14T20:00:00Z";
    await writeLead(kv as never, s, await s.id(from), { email: from, name: "Maya Vale", kind: "portraits", stage: "Delivered", stageAt: at, firstAt: at, lastAt: at, unread: false, events: [{ at, kind: "booking", ref: "b1", note: "Portraits" }] }, null);
    await addMail(db, s, { id: "g9", thread: "t9", person: "p9", category: "client", state: "new", received: Date.now() }, { from, name: "Maya Vale", subject: "More photos", text: "Could I get six more?" });
    await POST(req("POST", { id: "g9", do: "open" }));
    expect(told).toContain("Extra gallery photos for this person: $15 each");
    told = "";
    await POST(req("POST", { id: "g2", do: "open" }));
    expect(told).toContain("Extra gallery photos on a new booking: $25 each");
  });

  it("refuses without a sign-in", async () => {
    expect((await GET(new Request("https://juliangigola.com/api/leads/desk"))).status).toBe(401);
  });

  it("answers 404 on every verb with REPLY_DESK off", async () => {
    ctx.env.REPLY_DESK = undefined;
    expect((await GET(req("GET"))).status).toBe(404);
    for (const what of ["open", "redraft", "not_lead", "send"]) expect((await POST(req("POST", { id: "g1", do: what, text: "x" }))).status).toBe(404);
  });

  it("lists the mail opened, without drafts", async () => {
    const { mail } = (await (await GET(req("GET"))).json()) as { mail: { id: string; body: { from: string } }[] };
    expect(mail.map((m) => m.id).sort()).toEqual(["g1", "g2", "g3"]);
    expect(mail.find((m) => m.id === "g1")!.body.from).toBe(ME);
  });

  it("drafts on the first open only, with the unchecked price marked", async () => {
    const one = (await (await POST(req("POST", { id: "g1", do: "open" }))).json()) as { draft: { text: string } };
    expect(one.draft.text).toContain("[[$900]]");
    expect(state("g1")).toBe("drafted");
    const used = aiCalls.length;
    await POST(req("POST", { id: "g1", do: "open" }));
    expect(aiCalls.length).toBe(used);
  });

  it("tells the model a private rate with its switch on, and never one without", async () => {
    const s = (await sealer(LEADS_KEY))!;
    await putOwn(ctx.env.INBOX as never, s, "rate", { id: "on", at: "2026-12-28T10:00:00Z", name: "Half day", price: 1111, reply: true });
    await putOwn(ctx.env.INBOX as never, s, "rate", { id: "off", at: "2026-12-28T10:00:00Z", name: "Full day", price: 2222 });
    await POST(req("POST", { id: "g1", do: "open" }));
    expect(told).toContain("Half day: $1,111");
    expect(told).not.toContain("2,222");
  });

  it("writes no draft for vendor mail, and files it as not a lead", async () => {
    const o = (await (await POST(req("POST", { id: "g3", do: "open" }))).json()) as { draft: unknown };
    expect(o.draft).toBeNull();
    expect((await POST(req("POST", { id: "g3", do: "not_lead" }))).status).toBe(200);
    expect(state("g3")).toBe("not_lead");
  });

  it("refuses a send to anyone but his own addresses, before any Gmail call", async () => {
    const before = gmailCalls;
    const res = await POST(req("POST", { id: "g2", do: "send", text: "Hi" }));
    expect(res.status).toBe(403);
    expect(gmailCalls).toBe(before);
    expect(sends).toBe(0);
  });

  it("refuses a send from QA's service token", async () => {
    expect((await POST(req("POST", { id: "g1", do: "send", text: "Hi" }, "qa"))).status).toBe(403);
    expect(sends).toBe(0);
  });

  it("sends once, in the thread, marks out, signature once; replied, and learned from", async () => {
    await POST(req("POST", { id: "g1", do: "open" }));
    const res = await POST(req("POST", { id: "g1", do: "send", text: "Hi Sam,\n\nThe session is [[$900]].\n\nBest," }));
    expect(res.status).toBe(200);
    expect(sends).toBe(1);
    const out = decode(raws[0]);
    expect(out).not.toContain("[[");
    expect(out).toContain("The session is $900.");
    expect(out).toContain("In-Reply-To: <in@example.com>");
    expect(out).toContain(`To: ${ME}`);
    expect(out.match(/SIG-LIVE/g)).toHaveLength(1);
    expect(state("g1")).toBe("replied");
    expect(db.raw.prepare("SELECT source FROM examples WHERE id = 's1'").get()).toEqual({ source: "sent" });

    // A retry, a second tab: nothing more goes.
    expect((await (await POST(req("POST", { id: "g1", do: "send", text: "Again" }))).json()).status).toBe("sent");
    expect(sends).toBe(1);
  });
});
