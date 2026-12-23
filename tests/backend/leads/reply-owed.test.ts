import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/leads/owed/route";
import { owedBody, pingReplyOwed, replyOwed } from "@/lib/leads/reply-owed";
import { recordLead } from "@/lib/leads/lead-store";
import type { LeadSummary } from "@/lib/leads/leads";
import { FakeKV, LEADS_KEY } from "../fakes";

/* The "Reply owed" ping: an Inquiry past 24 hours with no answer pushes once, repeats a day later, and stops when he
   replies (the lead leaves Inquiry). The push itself is mocked: nothing is sent. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const pushed = vi.hoisted(() => ({ calls: [] as { title: string; body: string; url?: string }[] }));
vi.mock("@/lib/leads/lead-push", async (orig) => ({
  ...(await orig<typeof import("@/lib/leads/lead-push")>()),
  notify: async (_kv: unknown, _s: unknown, p: never) => void pushed.calls.push(p),
}));

const H = 3600e3;
const T0 = Date.parse("2026-12-10T18:00:00Z");
const lead = (o: Partial<LeadSummary> = {}): LeadSummary => ({
  id: "a1",
  email: "ana@example.com",
  name: "Ana Lee",
  kind: "portrait-session",
  stage: "Inquiry",
  stageAt: new Date(T0).toISOString(),
  firstAt: new Date(T0).toISOString(),
  lastAt: new Date(T0).toISOString(),
  unread: true,
  ...o,
});

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  pushed.calls = [];
});

describe("replyOwed", () => {
  it("qualifies past 24 hours, not at 23", () => {
    expect(replyOwed([lead()], T0 + 23 * H)).toEqual([]);
    expect(replyOwed([lead()], T0 + 24 * H + 60e3)).toHaveLength(1);
  });

  it("skips replied, lost, trashed, archived, snoozed and test leads", () => {
    const at = T0 + 30 * H;
    const out = [
      lead({ stage: "Replied" }),
      lead({ stage: "Lost" }),
      lead({ trashedAt: new Date(T0).toISOString() }),
      lead({ archivedAt: new Date(T0).toISOString() }),
      lead({ snoozeUntil: new Date(at + H).toISOString() }),
      lead({ name: "TEST Ana" }),
    ];
    expect(replyOwed(out, at)).toEqual([]);
  });
});

describe("pingReplyOwed", () => {
  it("words the push: name, shoot, hours then days", () => {
    expect(owedBody(lead(), T0 + 26 * H)).toBe("Ana Lee · portrait session · waiting 26 h");
    expect(owedBody(lead({ kind: undefined }), T0 + 72 * H)).toBe("Ana Lee · waiting 3 d");
  });

  it("pings once a day: not an hour later, again after 23 hours, until he replies", async () => {
    const l = lead();
    const at = T0 + 25 * H;
    expect(await pingReplyOwed(kv, "vapid", [l], at)).toBe(1);
    expect(pushed.calls).toEqual([{ title: "Reply owed", body: "Ana Lee · portrait session · waiting 25 h", url: "/admin/leads?lead=a1" }]);
    expect(await pingReplyOwed(kv, "vapid", [l], at + H)).toBe(0);
    expect(await pingReplyOwed(kv, "vapid", [l], at + 22 * H)).toBe(0);
    expect(await pingReplyOwed(kv, "vapid", [l], at + 24 * H)).toBe(1);
    expect(pushed.calls.at(-1)!.body).toBe("Ana Lee · portrait session · waiting 2 d");
    // He replied: Gmail sync moved the lead to Replied.
    expect(await pingReplyOwed(kv, "vapid", [{ ...l, stage: "Replied" }], at + 48 * H)).toBe(0);
    expect(pushed.calls).toHaveLength(2);
    expect(kv.data.get("owed:a1")!.ttl).toBeGreaterThan(0);
  });

  it("pings each lead on its own marker", async () => {
    await pingReplyOwed(kv, "vapid", [lead({ id: "a1" })], T0 + 25 * H);
    expect(await pingReplyOwed(kv, "vapid", [lead({ id: "a1" }), lead({ id: "b2", name: "Ben" })], T0 + 26 * H)).toBe(1);
    expect(pushed.calls.at(-1)!.body).toMatch(/^Ben/);
  });
});

describe("POST /api/leads/owed", () => {
  const call = (auth = "Bearer worker-key") =>
    POST(new Request("https://juliangigola.com/api/leads/owed", { method: "POST", headers: { authorization: auth } }));

  it("refuses a wrong bearer, and pings an old inquiry from the desk's own store once", async () => {
    ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: "worker-key" };
    await recordLead(ctx.env as never, "old@example.com", { event: { at: "2026-01-01T10:00:00Z", kind: "inquiry", ref: "msg:o" }, name: "Old Lead" });
    ctx.env.VAPID_KEY = "vapid";
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(pushed.calls).toEqual([]);
    expect(await (await call()).json()).toEqual({ pinged: 1 });
    expect(await (await call()).json()).toEqual({ pinged: 0 });
    expect(pushed.calls).toHaveLength(1);
    expect(pushed.calls[0].title).toBe("Reply owed");
  });
});
