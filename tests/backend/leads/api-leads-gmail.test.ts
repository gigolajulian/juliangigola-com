import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/leads/gmail/route";
import { forgetToken } from "@/lib/google";
import { CURSOR } from "@/lib/leads/sync/gmail-sync";
import { FakeKV, LEADS_KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { personKey, readLead, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent } from "@/lib/leads/leads";

/* /api/leads/gmail: the booking Worker's cron, WORKER_KEY as bearer.
   The first run only records where Gmail's history stands. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const SECRET = "worker-key-for-tests";
const OAUTH = JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r" });
const call = (auth?: string) =>
  POST(new Request("https://juliangigola.com/api/leads/gmail", { method: "POST", headers: auth ? { authorization: auth } : {} }));

let kv: FakeKV;
beforeEach(() => {
  forgetToken();
  kv = new FakeKV();
  ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH };
  vi.stubGlobal("fetch", async (url: string) =>
    url.includes("oauth2")
      ? Response.json({ access_token: "t", expires_in: 3600 })
      : url.endsWith("/profile")
        ? Response.json({ historyId: "4242" })
        : Response.json({}, { status: 404 }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/leads/gmail", () => {
  it("refuses no bearer, a wrong one, and every call while the secret is unset", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    ctx.env = { ...ctx.env, WORKER_KEY: undefined };
    expect((await call(`Bearer ${SECRET}`)).status).toBe(401);
    expect(kv.puts).toEqual([]);
  });

  it("is off without GCAL_OAUTH", async () => {
    ctx.env = { ...ctx.env, GCAL_OAUTH: undefined };
    expect((await call(`Bearer ${SECRET}`)).status).toBe(503);
  });

  it("starts the history cursor on its first run", async () => {
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ folded: 0 });
    expect(await kv.get(CURSOR)).toBe("4242");
  });

  it("skips a message deleted since history listed it, and moves the cursor past it", async () => {
    await kv.put(CURSOR, "100");
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("oauth2")
        ? Response.json({ access_token: "t", expires_in: 3600 })
        : url.includes("/history")
          ? Response.json({ history: [{ id: "101", messagesAdded: [{ message: { id: "gone" } }] }], historyId: "101" })
          : Response.json({ error: { message: "Requested entity was not found." } }, { status: 404 }),
    );
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await kv.get(CURSOR)).not.toBe("100");
  });

  it("folds mail from a person on a lead into that lead, and skips a stranger", async () => {
    const s = await sealer(LEADS_KEY)!;
    const id = await s.id("brand@example.com");
    await writeLead(kv as never, s, id, {
      ...applyLeadEvent(null, "brand@example.com", { event: { at: "2026-11-15T10:00:00Z", kind: "inquiry" } }),
      people: [{ name: "Ana", email: "ana@agency.com" }],
    });
    await kv.put(personKey(await s.id("ana@agency.com")), id);
    await kv.put(CURSOR, "100");
    const msg = (mid: string, from: string) => ({
      id: mid,
      labelIds: ["INBOX"],
      internalDate: String(Date.UTC(2026, 10, 15, 12)),
      payload: {
        headers: [
          { name: "From", value: from },
          { name: "Subject", value: "Shot list" },
          ...(from.includes("shop") ? [{ name: "List-Unsubscribe", value: "<mailto:u@shop.com>" }] : []),
        ],
      },
    });
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("oauth2")
        ? Response.json({ access_token: "t", expires_in: 3600 })
        : url.includes("/history")
          ? Response.json({
              history: [{ id: "101", messagesAdded: [{ message: { id: "m1" } }, { message: { id: "m2" } }] }],
              historyId: "101",
            })
          : Response.json(url.includes("/messages/m1") ? msg("m1", "Ana Diaz <ana@agency.com>") : msg("m2", "news@shop.com")),
    );
    expect(await (await call(`Bearer ${SECRET}`)).json()).toEqual({ folded: 1 });
    expect((await readLead(kv as never, s, id))?.events.map((e) => e.kind)).toEqual(["inquiry", "wrote"]);
    expect(await readLead(kv as never, s, await s.id("ana@agency.com"))).toBeNull();
  });

  describe("a stranger's first email", () => {
    const mail = (mid: string, from: string, more: { name: string; value: string }[] = [], labels = ["INBOX"]) => ({
      id: mid,
      labelIds: labels,
      snippet: "Hi, are you free in March for portraits?",
      internalDate: String(Date.UTC(2026, 11, 10, 12)),
      payload: { headers: [{ name: "From", value: from }, { name: "Subject", value: "Portraits" }, ...more] },
    });
    const run = async (msgs: Record<string, unknown>) => {
      await kv.put(CURSOR, "100");
      vi.stubGlobal("fetch", async (url: string) =>
        url.includes("oauth2")
          ? Response.json({ access_token: "t", expires_in: 3600 })
          : url.includes("/history")
            ? Response.json({
                history: [{ id: "101", messagesAdded: Object.keys(msgs).map((id) => ({ message: { id } })) }],
                historyId: "101",
              })
            : Response.json(msgs[url.match(/messages\/([^?]+)/)![1]]),
      );
      return (await (await call(`Bearer ${SECRET}`)).json()) as { folded: number };
    };

    it("becomes an unsorted lead from email; bulk, automated and his own mail do not", async () => {
      const s = (await sealer(LEADS_KEY))!;
      const out = await run({
        a: mail("a", "Mia Chen <mia@gmail.com>"),
        b: mail("b", "news@shop.com", [{ name: "List-Unsubscribe", value: "<mailto:u@shop.com>" }]),
        c: mail("c", "Stripe <no-reply@stripe.com>"),
        d: mail("d", "Website <enquiries@notifications.juliangigola.com>"),
        e: mail("e", "Out <away@firm.com>", [{ name: "Auto-Submitted", value: "auto-replied" }]),
        f: mail("f", "Deals <deals@brand.com>", [], ["INBOX", "CATEGORY_PROMOTIONS"]),
        p: mail("p", "picdrop <hello@picdrop.com>"),
      });
      expect(out).toEqual({ folded: 1 });
      const mia = await readLead(kv as never, s, await s.id("mia@gmail.com"));
      expect(mia).toMatchObject({ name: "Mia Chen", stage: "Inquiry", source: "Email", flags: ["unsorted"], unread: true });
      expect(mia?.snippet).toContain("March");
      for (const who of [
        "news@shop.com",
        "no-reply@stripe.com",
        "enquiries@notifications.juliangigola.com",
        "away@firm.com",
        "deals@brand.com",
        "hello@picdrop.com",
      ])
        expect(await readLead(kv as never, s, await s.id(who))).toBeNull();
    });

    it("skips ADMIN_EMAILS and a person deleted for good", async () => {
      ctx.env = { ...ctx.env, ADMIN_EMAILS: "me@personal.com" };
      const s = (await sealer(LEADS_KEY))!;
      await kv.put(`gone:${await s.id("old@client.com")}`, "");
      expect(await run({ g: mail("g", "Julian <me@personal.com>"), o: mail("o", "old@client.com") })).toEqual({ folded: 0 });
    });

    it("his reply sorts it", () => {
      const l = applyLeadEvent(null, "mia@gmail.com", { event: { at: "2026-12-10T12:00:00Z", kind: "wrote" }, flag: "unsorted" });
      expect(l.flags).toEqual(["unsorted"]);
      expect(applyLeadEvent(l, l.email, { event: { at: "2026-12-10T13:00:00Z", kind: "replied", ref: "r" } }).flags).toBeUndefined();
    });
  });

  describe("catch-up", () => {
    const history = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: String(101 + i), messagesAdded: [{ message: { id: `m${i}` } }] }));
    const stub = (n: number, fail?: string) => {
      const reads: string[] = [];
      vi.stubGlobal("fetch", async (url: string) => {
        if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
        if (url.includes("/history")) return Response.json({ history: history(n), historyId: String(100 + n) });
        const id = url.match(/messages\/([^?]+)/)![1];
        if (id === fail) return Response.json({ error: { message: "boom" } }, { status: 500 });
        reads.push(id);
        return Response.json({
          id,
          labelIds: ["INBOX"],
          payload: {
            headers: [
              { name: "From", value: "news@shop.com" },
              { name: "Precedence", value: "bulk" },
            ],
          },
        });
      });
      return reads;
    };

    it("reads past the old 25 in one run", async () => {
      await kv.put(CURSOR, "100");
      const reads = stub(60);
      expect((await call(`Bearer ${SECRET}`)).status).toBe(200);
      expect(reads).toHaveLength(60);
      expect(await kv.get(CURSOR)).toBe("160");
    });

    it("stops at the message cap and resumes from the last finished record", async () => {
      await kv.put(CURSOR, "100");
      const reads = stub(250);
      await call(`Bearer ${SECRET}`);
      expect(reads).toHaveLength(200);
      expect(await kv.get(CURSOR)).toBe("300");
    });

    it("keeps what it read when Gmail fails mid-run", async () => {
      await kv.put(CURSOR, "100");
      stub(10, "m4");
      expect((await call(`Bearer ${SECRET}`)).status).not.toBe(200);
      expect(await kv.get(CURSOR)).toBe("104");
    });
  });
});
