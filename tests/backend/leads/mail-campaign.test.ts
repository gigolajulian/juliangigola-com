import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, FakeStore, fakeLock, GOOGLE_OAUTH, TEST_ACCESS, LEADS_KEY } from "../fakes";
import { forgetToken } from "@/lib/google";
import { writeLead } from "@/lib/leads/lead-store";
import type { Lead, Stage } from "@/lib/leads/leads";
import { forgetSignature } from "@/lib/leads/mail/build";
import { sealer } from "@/lib/seal";
import { BookingLock } from "@/worker/booking-lock";

/* Campaign batches (MAIL PROTO PLAN-campaigns.md, path B): one draft per
   person, never twice, only to MAIL_PROTO_TO while client mail is on hold.
   Gmail is faked; `made` counts every draft Gmail was asked to create. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
vi.mock("@/lib/admin/access", async (real) => {
  const m = await real<typeof import("@/lib/admin/access")>();
  const verifyAccess = async (token?: string) => (token === "human" ? m.ADMIN_EMAIL : null);
  return { ...m, verifyAccess, viaAccess: async (r: Request) => (await verifyAccess(m.accessToken(r))) === m.ADMIN_EMAIL && m.ownWrite(r) };
});
const { POST, PUT } = await import("@/app/api/leads/campaign/route");

let made: { to: string; raw: string }[];
let failNext: number;
let store: FakeStore;
let kv: FakeKV;

const DAY = 86_400_000;
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString();

async function lead(email: string, stage: Stage, name = "Ana Reyes", daysAgo = 30) {
  const s = (await sealer(LEADS_KEY))!;
  const l: Lead = { email, name, stage, stageAt: iso(daysAgo), firstAt: iso(daysAgo), lastAt: iso(daysAgo), kind: "portrait", unread: false, events: [] };
  await writeLead(kv as never, s, await s.id(email), l);
}

beforeEach(() => {
  forgetToken();
  forgetSignature();
  made = [];
  failNext = 0;
  store = new FakeStore();
  kv = new FakeKV();
  ctx.env = {
    TEST_ACCESS,
    INBOX: kv,
    LEADS_KEY,
    GCAL_OAUTH: GOOGLE_OAUTH,
    BOOKING_SECRET: "test-booking-secret",
    MAIL_PROTO_TO: "me@juliantest.com, Ana.Test+promo@gmail.com",
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: store }, { GCAL_OAUTH: GOOGLE_OAUTH })),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    const path = new URL(url).pathname.replace("/gmail/v1/users/me", "");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    await new Promise((go) => setTimeout(go, 2));
    if (path.startsWith("/settings/sendAs/")) return Response.json({ signature: "<div>SIG</div>" });
    if (path === "/drafts" && init?.method === "POST") {
      if (failNext > 0) return (failNext--, Response.json({ error: { message: "backend error" } }, { status: 500 }));
      const raw = atob(body.message.raw.replace(/-/g, "+").replace(/_/g, "/"));
      made.push({ to: /^To: (.*)$/m.exec(raw)![1].trim(), raw });
      return Response.json({ id: `d${made.length}`, message: { id: `m${made.length}`, threadId: `t${made.length}` } });
    }
    const d = /^\/drafts\/d(\d+)$/.exec(path)?.[1];
    if (d) {
      const m = made[Number(d) - 1];
      const to = /^To: (.*)$/m.exec(m.raw)![1].trim();
      return Response.json({ id: `d${d}`, message: { id: `m${d}`, threadId: `t${d}`, payload: { headers: [{ name: "To", value: to }] } } });
    }
    return Response.json({ error: { message: "not faked" } }, { status: 404 });
  });
});

const call = (method: "POST" | "PUT", body: unknown) =>
  (method === "POST" ? POST : PUT)(
    new Request("https://juliangigola.com/api/leads/campaign", { method, headers: { "cf-access-jwt-assertion": "human" }, body: JSON.stringify(body) }),
  );
const batch = async (body: Record<string, unknown>) => {
  const res = await call("POST", { campaign: "spring", make: true, ...body });
  return { status: res.status, out: (await res.json()) as Record<string, never> };
};

describe("campaign batch", () => {
  beforeEach(async () => {
    await lead("me@juliantest.com", "Delivered", "Julian Test");
    await lead("client@example.com", "Quoted", "Real Client");
  });

  it("dry run lists who would get it with the filled text, and drafts or claims nothing", async () => {
    const res = await call("POST", { campaign: "spring" });
    const out = (await res.json()) as { would: { to: string; text: string; test: boolean }[] };
    expect(res.status).toBe(200);
    expect(out.would.map((w) => [w.to, w.test]).sort()).toEqual([
      ["client@example.com", false],
      ["me@juliantest.com", true],
    ]);
    expect(out.would[0].text).toMatch(/^Hi (Julian|Real),/);
    expect(out.would[0].text).toContain("If you'd rather not get these, reply and I'll take you off.");
    expect(made).toHaveLength(0);
    expect(store.data.size).toBe(0);
  });

  it("drafts only for MAIL_PROTO_TO addresses; a client is held with no Gmail call and no claim", async () => {
    const { out } = await batch({});
    expect(made.map((m) => m.to)).toEqual(["me@juliantest.com"]);
    expect(out.held).toEqual(["client@example.com"]);
    expect([...store.data.keys()].filter((k) => k.startsWith("campaign:"))).toEqual(["campaign:spring:me@juliantest.com"]);
  });

  it("never drafts the same campaign twice for one person across runs", async () => {
    await batch({});
    const { out } = await batch({});
    expect(made).toHaveLength(1);
    expect(out.drafted).toEqual([]);
    expect(out.skipped).toContainEqual({ to: "me@juliantest.com", why: "already got it" });
  });

  it("two batches at the same moment make one draft per person", async () => {
    await Promise.all([batch({}), batch({}), batch({})]);
    expect(made).toHaveLength(1);
  });

  it("matches the allowlist and the ledger by canonical address (case, dots, plus)", async () => {
    await lead("AnaTest@gmail.com", "Delivered");
    await batch({});
    expect(made.map((m) => m.to).sort()).toEqual(["AnaTest@gmail.com", "me@juliantest.com"]);
    await lead("ana.test+spring@gmail.com", "Delivered");
    await batch({});
    expect(made).toHaveLength(2);
  });

  it("respects do-not-email: no draft and no claim", async () => {
    expect((await call("PUT", { to: "Me@JulianTest.com", noEmail: true })).status).toBe(200);
    const { out } = await batch({});
    expect(made).toHaveLength(0);
    expect(out.skipped).toContainEqual({ to: "me@juliantest.com", why: "do not email" });
    expect(store.data.has("campaign:spring:me@juliantest.com")).toBe(false);
    await call("PUT", { to: "me@juliantest.com", noEmail: false });
    await batch({});
    expect(made).toHaveLength(1);
  });

  it("refuses to draft when MAIL_PROTO_TO is unset", async () => {
    ctx.env.MAIL_PROTO_TO = "";
    const { status } = await batch({});
    expect(status).toBe(503);
    expect(made).toHaveLength(0);
  });

  it("refuses a paused campaign, dry run included", async () => {
    expect((await call("POST", { campaign: "testimonial" })).status).toBe(409);
    expect((await batch({ campaign: "testimonial" })).status).toBe(409);
    expect(made).toHaveLength(0);
  });

  it("refuses a template with a gap left: mini sessions need dates and price", async () => {
    await lead("past@example.com", "Lost");
    expect((await batch({ campaign: "mini-session" })).status).toBe(400);
    const { out } = await batch({ campaign: "mini-session", vars: { dates: "March 8 and 9", price: "$150", first: "X" } });
    expect(made).toHaveLength(1);
    expect(made[0].raw).toContain("Mini sessions on March 8 and 9");
    expect(out.held).toEqual(["past@example.com"]);
  });

  it("gives the claim back when Gmail fails, so the next run drafts", async () => {
    failNext = 1;
    const first = await batch({});
    expect(first.out.failed).toHaveLength(1);
    expect(made).toHaveLength(0);
    await batch({});
    expect(made).toHaveLength(1);
  });

  it("spring skips anyone mini sessions reached in the last two weeks", async () => {
    await batch({ campaign: "mini-session", vars: { dates: "March 8", price: "$150" } });
    expect(made).toHaveLength(1);
    const { out } = await batch({});
    expect(made).toHaveLength(1);
    expect(out.skipped).toContainEqual({ to: "me@juliantest.com", why: "got mini-session in the last 14 days" });
  });

  it("drafts nothing when the lock doesn't know the ledger yet (older booking Worker)", async () => {
    ctx.env.BOOKING_LOCK = fakeLock({ fetch: async () => Response.json({ error: "unknown op" }, { status: 400 }) });
    const { status } = await batch({});
    expect(status).toBe(503);
    expect(made).toHaveLength(0);
  });
});
