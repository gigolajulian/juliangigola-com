import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "@/app/api/leads/stage-rules/route";
import { patchLead } from "@/lib/leads/lead-patch";
import { writeLead } from "@/lib/leads/lead-store";
import { sealer } from "@/lib/seal";
import type { Lead } from "@/lib/leads/leads";
import { FakeKV, LEADS_KEY, TEST_ACCESS } from "../fakes";

/* The checks for Confirmed he can turn off (lib/leads/deal-rules.ts), and that the server's own check reads them. Fake people only. */

const flags = vi.hoisted(() => ({ rules: true, look: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flags.rules;
  },
}));
vi.mock("@/lib/flags/leadlook", () => ({
  get LEAD_LOOK() {
    return flags.look;
  },
}));
const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const AT = "2026-12-01T10:00:00.000Z";
const s = (await sealer(LEADS_KEY))!;
let kv: FakeKV, id: string;
const call = (method: "GET" | "PUT", body?: unknown, key: string | null = TEST_ACCESS) =>
  (method === "GET" ? GET : PUT)(
    new Request("https://juliangigola.com/api/leads/stage-rules", {
      method,
      headers: key ? { "cf-access-jwt-assertion": key } : {},
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
const rules = async () => ((await (await call("GET")).json()) as { rules: unknown }).rules;
const confirm = async (o: Partial<Lead> = {}) => {
  await writeLead(kv as never, s, id, { email: "maya@example.test", name: "Maya Ortiz", stage: "Quoted", stageAt: AT, firstAt: AT, lastAt: AT, unread: false, events: [], ...o });
  const r = await patchLead(kv as never, s, { id, stage: "Confirmed" });
  return "error" in r ? r.error : r.lead.stage;
};

beforeEach(async () => {
  Object.assign(flags, { rules: true, look: true });
  kv = new FakeKV();
  id = await s.id("maya@example.test");
  ctx.env = { INBOX: kv, TEST_ACCESS, LEADS_KEY };
});

describe("the stage rules", () => {
  it("are both on until he turns one off, and the server asks only the ones left on", async () => {
    expect(await rules()).toEqual({ date: true, paid: true });
    expect(await confirm()).toBe("Confirmed needs a shoot date and a paid deposit.");
    expect((await call("PUT", { rules: { date: true, paid: false } })).status).toBe(200);
    expect(await rules()).toEqual({ date: true, paid: false });
    expect(await confirm()).toBe("Confirmed needs a shoot date.");
    await call("PUT", { rules: { date: false, paid: true } });
    expect(await confirm()).toBe("Confirmed needs a paid deposit.");
    await call("PUT", { rules: { date: false, paid: false } });
    expect(await confirm()).toBe("Confirmed");
  });

  it("stay on for anything but a plain false", async () => {
    await call("PUT", { rules: { date: "no", paid: 0 } });
    expect(await rules()).toEqual({ date: true, paid: true });
    await call("PUT", { rules: null });
    expect(await rules()).toEqual({ date: true, paid: true });
    await kv.put("leads:stage-rules", "{broken");
    expect(await rules()).toEqual({ date: true, paid: true });
    expect(await confirm()).toMatch(/^Confirmed needs/);
  });

  it("are not read or saved unless both flags are on", async () => {
    await call("PUT", { rules: { date: false, paid: false } });
    flags.look = false;
    expect(await confirm()).toBe("Confirmed needs a shoot date and a paid deposit.");
    expect((await call("PUT", { rules: { date: false, paid: false } })).status).toBe(404);
    // Without the rules a move to Confirmed asks nothing, as before.
    Object.assign(flags, { rules: false, look: true });
    expect(await confirm()).toBe("Confirmed");
  });

  it("need his sign-in", async () => {
    expect((await call("GET", undefined, null)).status).toBe(401);
    expect((await call("PUT", { rules: { date: false } }, null)).status).toBe(401);
  });
});

describe("a yes to the quote", () => {
  it("is stored with the new look alone, and not with neither flag", async () => {
    const yes = async () => {
      await writeLead(kv as never, s, id, { email: "maya@example.test", name: "Maya Ortiz", stage: "Quoted", stageAt: AT, firstAt: AT, lastAt: AT, unread: false, events: [] });
      const r = await patchLead(kv as never, s, { id, quoteYes: true });
      return "error" in r ? r.error : !!r.lead.quoteYes;
    };
    flags.rules = false;
    expect(await yes()).toBe(true);
    flags.look = false;
    expect(await yes()).toBe(false);
  });
});
