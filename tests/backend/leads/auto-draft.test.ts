import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as gmail } from "@/app/api/leads/gmail/route";
import { forgetToken } from "@/lib/google";
import { putOwn } from "@/lib/leads/own-store";
import { sealer } from "@/lib/seal";
import { CURSOR } from "@/lib/leads/sync/gmail-sync";
import { FakeKV, LEADS_KEY } from "../fakes";
import { d1 } from "./mail-d1";

/* A stranger's first email: a reply drafted into Gmail (never sent), kept on the desk, and one ping. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const pushes = vi.hoisted(() => [] as { title: string; body: string }[]);
vi.mock("@/lib/leads/lead-push", async (orig) => ({
  ...(await orig<typeof import("@/lib/leads/lead-push")>()),
  notify: async (_kv: unknown, _secret: unknown, p: { title: string; body: string }) => void pushes.push(p),
}));

const SECRET = "worker-key-for-tests";
const OAUTH = JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r" });
const b64 = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_");
const MSG = {
  id: "m1",
  threadId: "t1",
  labelIds: ["INBOX"],
  internalDate: String(Date.UTC(2026, 11, 13)),
  snippet: "I'd love to help on a music video set",
  payload: {
    mimeType: "text/plain",
    headers: [
      { name: "From", value: "Kaelyn Abeyta <kaelyn@example.com>" },
      { name: "Subject", value: "Interested in visual storytelling projects" },
      { name: "Message-ID", value: "<m1@mail.example.com>" },
    ],
    body: { data: b64("Hi Julian, I'm a film student and would love to help on a music video set.") },
  },
};

let kv: FakeKV;
let posts: { url: string; body: string }[];
const run = () => gmail(new Request("https://x/api/leads/gmail", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }));

beforeEach(async () => {
  forgetToken();
  kv = new FakeKV();
  pushes.length = 0;
  posts = [];
  await kv.put(CURSOR, "100");
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    if (url.includes("/history")) return Response.json({ history: [{ id: "101", messagesAdded: [{ message: { id: "m1" } }] }], historyId: "101" });
    if (url.includes("/sendAs/")) return Response.json({ signature: "<b>Julian</b>" });
    if (url.includes("/drafts")) {
      if (init?.method === "POST") posts.push({ url, body: String(init.body) });
      return Response.json({ id: "d1", message: { id: "dm1", threadId: "t1" } });
    }
    return Response.json(MSG);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("a stranger's first email", () => {
  it("desk on: one Gmail draft in their thread, kept on the desk row, and one Draft ready ping", async () => {
    const db = d1();
    const ai = { run: async (model: string) => (model.includes("bge") ? { data: [[1, 0, 0]] } : { response: "brand" }) };
    ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH, MAIL_DB: db, AI: ai, REPLY_DESK: "1", VAPID_KEY: "v" };
    expect((await run()).status).toBe(200);
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0].body)).toMatchObject({ message: { threadId: "t1" } });
    expect(db.raw.prepare("SELECT state FROM mail WHERE id = 'm1'").get()).toEqual({ state: "drafted" });
    expect(pushes).toEqual([expect.objectContaining({ title: "Draft ready", body: "Kaelyn Abeyta, Brand or editorial" })]);
  });

  it("tells the model a private rate with its switch on, and never one without", async () => {
    const s = (await sealer(LEADS_KEY))!;
    await putOwn(kv as never, s, "rate", { id: "on", at: "2026-12-28T10:00:00Z", name: "Half day", price: 1111, reply: true });
    await putOwn(kv as never, s, "rate", { id: "off", at: "2026-12-28T10:00:00Z", name: "Full day", price: 2222 });
    const told: string[] = [];
    const ai = { run: async (model: string, input: unknown) => (told.push(JSON.stringify(input)), model.includes("bge") ? { data: [[1, 0, 0]] } : { response: "brand" }) };
    ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH, MAIL_DB: d1(), AI: ai, REPLY_DESK: "1", VAPID_KEY: "v" };
    expect((await run()).status).toBe(200);
    expect(posts).toHaveLength(1);
    expect(told.join()).toContain("Half day: $1,111");
    expect(told.join()).not.toContain("2,222");
  });

  it("desk off: no draft, one New inquiry ping, never New reply", async () => {
    ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH, VAPID_KEY: "v" };
    expect((await run()).status).toBe(200);
    expect(posts).toEqual([]);
    expect(pushes).toEqual([expect.objectContaining({ title: "New inquiry", body: "Kaelyn Abeyta", url: expect.stringMatching(/^\/admin\/leads\?lead=\w+/) })]);
  });
});
