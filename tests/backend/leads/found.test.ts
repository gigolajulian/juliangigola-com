import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, FakeStore, fakeLock, LEADS_KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { BookingLock } from "@/worker/booking-lock";
import { findLead, recordLead } from "@/lib/leads/lead-store";
import { foldFound, FOUND_OPEN_MS, FOUND_WAIT_MS } from "@/lib/leads/found";
import { foundSource } from "@/lib/leads/source";

/* "How did you find me?" on the booked screen: kept under the booking, then put on the lead by the ten-minute run. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { POST } = await import("@/app/api/booking/[id]/found/route");
const { POST: run } = await import("@/app/api/leads/abandon/route");

const ID = "AbCdEfGh12345678";
const EMAIL = "qa@example.com";
let kv: FakeKV;
let storage: FakeStore;
let allowed: boolean;
const booking = (over: object = {}) =>
  storage.put(`b:${ID}`, { id: ID, slug: "portraits", session: "Portraits", name: "QA Test", email: EMAIL, at: new Date().toISOString(), ...over });
const lead = (source?: string) =>
  recordLead(ctx.env as never, EMAIL, { event: { at: new Date().toISOString(), kind: "booking", ref: ID, note: "Portraits" }, name: "QA Test", source });
const sourceNow = async () => (await findLead(kv as never, (await sealer(LEADS_KEY))!, EMAIL)).lead?.source;
const tap = (found: unknown, id = ID) =>
  POST(new Request(`https://juliangigola.com/api/booking/${id}/found`, { method: "POST", body: JSON.stringify({ found }) }), {
    params: Promise.resolve({ id }),
  });
const later = () => foldFound(ctx.env as never, Date.now() + FOUND_WAIT_MS + 1000);

beforeEach(async () => {
  kv = new FakeKV();
  storage = new FakeStore();
  allowed = true;
  ctx.env = {
    INBOX: kv,
    LEADS_KEY,
    WORKER_KEY: "worker-key-for-tests",
    BOOKING_LOCK: fakeLock(new BookingLock({ storage }, {})),
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: allowed }) },
  };
  await booking();
});

describe("POST /api/booking/<id>/found", () => {
  it("goes on the lead at the next run, and keeps the booking on it", async () => {
    await lead();
    expect((await tap("A friend or referral")).status).toBe(200);
    // not at once: the booking's own lines are still landing on the lead
    expect(await sourceNow()).toBeUndefined();
    expect(await foldFound(ctx.env as never)).toBe(0);
    expect(await later()).toBe(1);
    const { lead: l } = await findLead(kv as never, (await sealer(LEADS_KEY))!, EMAIL);
    expect(l).toMatchObject({ source: "A friend or referral", stage: "Confirmed" });
    expect(l!.events.map((e) => e.kind)).toEqual(["booking"]);
    expect(await later()).toBe(0);
  });

  it("takes the last tap, and none after a second tap on the same one", async () => {
    await lead();
    await tap("Google");
    await tap("Instagram");
    await later();
    expect(await sourceNow()).toBe("Instagram");
    await tap("Google");
    await tap("");
    expect(await later()).toBe(0);
    expect(await sourceNow()).toBe("Instagram");
  });

  it("refuses anything but the five answers, an unknown booking, and one from days ago", async () => {
    for (const bad of ["<b>x</b>", 5, null, undefined, "Referral"]) expect((await tap(bad)).status).toBe(400);
    expect((await tap("Google", "x")).status).toBe(400);
    expect((await tap("Google", "ZZZZZZZZ12345678")).status).toBe(404);
    await booking({ at: new Date(Date.now() - FOUND_OPEN_MS - 1000).toISOString() });
    expect((await tap("Google")).status).toBe(404);
    allowed = false;
    expect((await tap("Google")).status).toBe(429);
    expect([...kv.data.keys()].filter((k) => k.startsWith("found:"))).toEqual([]);
  });

  it("makes no lead of its own, and drops the answer when there is none", async () => {
    await tap("Google");
    expect(await later()).toBe(1);
    expect(await sourceNow()).toBeUndefined();
  });

  it("is folded by the Worker's ten-minute call, with the follow-up mail off", async () => {
    await lead();
    await kv.put(`found:${ID}`, "Google", { metadata: { at: Date.now() - FOUND_WAIT_MS - 1000 } });
    const req = (auth?: string) => new Request("https://juliangigola.com/api/leads/abandon", { method: "POST", headers: auth ? { authorization: auth } : {} });
    expect((await run(req())).status).toBe(401);
    expect(await sourceNow()).toBeUndefined();
    expect(await (await run(req("Bearer worker-key-for-tests"))).json()).toEqual({ off: true, sent: 0 });
    expect(await sourceNow()).toBe("Google");
  });
});

describe("foundSource", () => {
  it("beats what the visit showed, and a source that says nothing", () => {
    expect(foundSource("Google", "A friend or referral", "Google")).toBe("A friend or referral");
    for (const none of [undefined, "Direct", "Booking page", "Email", "My site"]) expect(foundSource(none, "Instagram")).toBe("Instagram");
  });
  it("keeps the assistant's own site, his own pick, and anything known over Other", () => {
    expect(foundSource("chatgpt.com", "ChatGPT / AI", "chatgpt.com")).toBe("chatgpt.com");
    expect(foundSource("Referral", "Google", "Instagram")).toBe("Referral");
    expect(foundSource("Google", "Other", "Google")).toBe("Google");
  });
});
