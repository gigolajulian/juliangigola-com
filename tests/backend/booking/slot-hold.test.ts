import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEPOSITS, EXTRAS, half, PRICES } from "@/tests/prices";
import { FakeKV, FakeStore, fakeLock, reply } from "../fakes";
import { forgetToken } from "@/lib/google";
import { lockOp } from "@/lib/lock/client";
import { HOLD_MS } from "@/lib/booking/engine";
import { BookingLock } from "@/worker/booking-lock";

/* The slot hold (`holdOwn` in `lib/booking/engine.ts`): POST /api/deposit
   holds the time before it makes the PaymentIntent, so a second client gets
   "held" and no intent; the picker hides the time; only the intent carrying
   the hold may book it; the hold lapses after HOLD_MS. */

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-11T20:00:00Z")); // a Wednesday, noon in San Jose

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { POST: deposit } = await import("@/app/api/deposit/route");
const { GET: slots } = await import("@/app/api/slots/route");
const { POST: release } = await import("@/app/api/deposit/release/route");
const { POST: webhook } = await import("@/app/api/stripe/route");
import { DEPOSIT_KIND, CURRENCY } from "@/lib/leads/deposit-terms";

const OAUTH = JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "c" });
// Wednesday 2026-11-18, 10 AM Pacific.
const START = "2026-11-18T18:00:00.000Z";
// One hold id per tab, as the card sends it (`holdId` in deposit-step.tsx).
const BODY = {
  slug: "portraits",
  start: START,
  timeZone: "America/Los_Angeles",
  name: "QA One",
  email: "one@example.com",
  hold: "11111111-1111-4111-8111-111111111111",
  /** The deposit the page showed, as the card sends it. */
  shown: DEPOSITS.portraits,
};
const OTHER = { ...BODY, name: "QA Two", email: "two@example.com", hold: "22222222-2222-4222-8222-222222222222" };
const WHSEC = "whsec_test";
async function stripeEvent(type: string, metadata: Record<string, string>) {
  const body = JSON.stringify({ type, data: { object: { id: "pi_TEST10000000", currency: CURRENCY, metadata } } });
  const at = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WHSEC), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${at}.${body}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return webhook(
    new Request("https://juliangigola.com/api/stripe", { method: "POST", body, headers: { "stripe-signature": `t=${at},v1=${hex}` } }),
  );
}
const giveBack = (hold: unknown) =>
  release(new Request("https://juliangigola.com/api/deposit/release", { method: "POST", body: JSON.stringify({ hold }) }));
const post = (body: unknown) =>
  deposit(new Request("https://juliangigola.com/api/deposit", { method: "POST", body: JSON.stringify(body) }));

let intents: URLSearchParams[];
let stripeDown: boolean;
let inserts: number;
let store: FakeStore;
beforeEach(() => {
  forgetToken();
  intents = [];
  stripeDown = false;
  inserts = 0;
  store = new FakeStore();
  ctx.env = {
    INBOX: new FakeKV(),
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
    DOWNLOAD_LIMIT: { limit: async () => ({ success: true }) },
    STRIPE_SECRET_KEY: "sk_test_x",
    STRIPE_WEBHOOK_SECRET: WHSEC,
    GCAL_OAUTH: OAUTH,
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: store }, { GCAL_OAUTH: OAUTH })),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return reply({ access_token: "t", expires_in: 3600 });
    if (url.includes("/freeBusy")) return reply({ calendars: { primary: { busy: [] } } });
    if (url.includes("/calendars/primary/events?") && init?.method === "POST") return reply({ id: `ev${++inserts}` });
    if (url.includes("/calendars/primary/events")) return reply({ items: [] });
    if (url.endsWith("/payment_intents") && stripeDown) return reply({}, 500);
    if (url.endsWith("/payment_intents")) {
      intents.push(new URLSearchParams(String(init?.body)));
      return reply({ id: `pi_TEST${intents.length}0000000`, client_secret: "s" });
    }
    return reply({}, 404);
  });
});
afterEach(() => vi.unstubAllGlobals());

const env = () => ctx.env as Parameters<typeof lockOp>[0];
const book = ({ hold: _, ...b }: typeof BODY, extra: { intent: string; hold?: string }) => lockOp(env(), "book", { ...b, ...extra });

describe("slot hold", () => {
  it("holds the time for the first client: the second is told it is held and gets no intent", async () => {
    expect((await post(BODY)).status).toBe(200);
    expect(intents[0].get("metadata[hold]")).toBe(BODY.hold);

    const second = await post(OTHER);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "Someone is booking this time. Pick another.", code: "held" });
    expect(intents).toHaveLength(1);
  });

  it("lets the holder retry with changed details, and after Stripe failed, under the same hold", async () => {
    stripeDown = true;
    expect((await post(BODY)).status).toBe(502);
    stripeDown = false;
    expect((await post({ ...BODY, name: "QA One Edited" })).status).toBe(200);
    expect(intents[0].get("metadata[hold]")).toBe(BODY.hold);
  });

  it("makes its own hold id when the card sends none or a bad one", async () => {
    expect((await post({ ...BODY, hold: "../not-a-hold" })).status).toBe(200);
    expect(intents[0].get("metadata[hold]")).toMatch(/^[0-9a-f-]{36}$/);
    expect(intents[0].get("metadata[hold]")).not.toBe("../not-a-hold");
  });

  it("holds the extra half hour too: a start that only fits without it is taken", async () => {
    // 10 AM with 30 more ends 12:00, and an hour stays clear after it
    expect((await post({ ...BODY, extras: "time", shown: half(PRICES.portraits + EXTRAS.time) })).status).toBe(200);
    expect(intents[0].get("metadata[extras]")).toBe("time");
    const held = (await lockOp(env(), "holds", null)).held;
    expect(held[0].end - held[0].start).toBe(120 * 6e4);
  });

  it("hides a held time from the picker", async () => {
    const q = "slug=portraits&start=2026-11-18&end=2026-11-18&timeZone=America/Los_Angeles";
    const before = (await (await slots(new Request(`https://juliangigola.com/api/slots?${q}`))).json()).slots["2026-11-18"];
    expect(before).toContain("2026-11-18T10:00:00-08:00");
    await post(BODY);
    const after = (await (await slots(new Request(`https://juliangigola.com/api/slots?${q}&fresh`))).json()).slots["2026-11-18"];
    expect(after).not.toContain("2026-11-18T10:00:00-08:00");
  });

  it("books the held time only for the intent carrying the hold, then ends the hold", async () => {
    await post(BODY);
    expect(await book(OTHER, { intent: "pi_OTHER00000000" })).toEqual({ ok: false, reason: "taken" });
    const own = await book(BODY, { intent: "pi_TEST10000000", hold: BODY.hold });
    expect(own.ok).toBe(true);
    expect((await lockOp(env(), "holds", null)).held).toEqual([]);
  });

  it("lapses after HOLD_MS", async () => {
    await post(BODY);
    vi.setSystemTime(Date.now() + HOLD_MS + 1);
    expect((await post(OTHER)).status).toBe(200);
    vi.setSystemTime(new Date("2026-11-11T20:00:00Z"));
  });

  it("opens the time at once when the card is left unpaid, and only for the hold's own id", async () => {
    await post(BODY);
    expect(await (await giveBack(OTHER.hold)).json()).toEqual({ released: false });
    expect((await post(OTHER)).status).toBe(409);
    expect((await giveBack("../nope")).status).toBe(400);
    expect(await (await giveBack(BODY.hold)).json()).toEqual({ released: true });
    expect((await post(OTHER)).status).toBe(200);
  });

  it("opens the time at once when the payment is declined or cancelled, for the site's own deposits only", async () => {
    await post(BODY);
    const take = intents[0].get("metadata[take]")!;
    expect(take).toMatch(/^[0-9a-f-]{36}$/);
    expect((await stripeEvent("payment_intent.payment_failed", { kind: "other", hold: BODY.hold, take })).status).toBe(200);
    expect((await post(OTHER)).status).toBe(409);
    expect((await stripeEvent("payment_intent.payment_failed", { kind: DEPOSIT_KIND, hold: BODY.hold, take })).status).toBe(200);
    expect((await post(OTHER)).status).toBe(200);
    const other = intents[1].get("metadata[take]")!;
    expect((await stripeEvent("payment_intent.canceled", { kind: DEPOSIT_KIND, hold: OTHER.hold, take: other })).status).toBe(200);
    expect((await lockOp(env(), "holds", null)).held).toEqual([]);
  });

  it("never frees a retry's hold for a late failure of the tab's earlier intent", async () => {
    await post(BODY);
    const first = intents[0].get("metadata[take]")!;
    await post(BODY); // declined, Pay again: same tab, same hold id, a new intent
    expect(intents[1].get("metadata[take]")).not.toBe(first);
    expect((await stripeEvent("payment_intent.payment_failed", { kind: DEPOSIT_KIND, hold: BODY.hold, take: first })).status).toBe(200);
    expect((await post(OTHER)).status).toBe(409);
    // An intent from before takes were stored names none: it is left to lapse.
    expect((await stripeEvent("payment_intent.payment_failed", { kind: DEPOSIT_KIND, hold: BODY.hold })).status).toBe(200);
    expect((await post(OTHER)).status).toBe(409);
  });

  it("falls back to the plain calendar check when the lock is not there", async () => {
    ctx.env = { ...ctx.env, BOOKING_LOCK: undefined };
    expect((await post(BODY)).status).toBe(200);
    expect(intents[0].get("metadata[hold]")).toBe(BODY.hold);
  });
});
