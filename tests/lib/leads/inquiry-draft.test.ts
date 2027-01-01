import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, FakeStore, fakeLock, GOOGLE_OAUTH, LEADS_KEY } from "../../backend/fakes";
import { d1 } from "../../backend/leads/mail-d1";
import { BookingLock } from "@/worker/booking-lock";
import { forgetToken } from "@/lib/google";
import { forgetSignature } from "@/lib/leads/mail/build";
import { findLead, personKey, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent, type Lead } from "@/lib/leads/leads";
import { eventSentence } from "@/components/leads/shared";
import { suggestFor } from "@/lib/leads/reply/inquiry";
import { sealer } from "@/lib/seal";

/* Item 5: a site inquiry, with the reply desk on, is tagged with its kind of shoot and session, gets a tracked reply
   draft in hello@'s Gmail (never sent) logged as Claude's, and one ping. Gmail and the model are fakes. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown>, work: [] as Promise<unknown>[] }));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: async () => ({ env: ctx.env, cf: { country: "US" }, ctx: { waitUntil: (p: Promise<unknown>) => void ctx.work.push(p) } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": `203.0.113.${Math.floor(Math.random() * 250)}`, host: "localhost:3000" }) }));
const pushes = vi.hoisted(() => [] as { title: string; body: string; url: string }[]);
vi.mock("@/lib/leads/lead-push", async (orig) => ({
  ...(await orig<typeof import("@/lib/leads/lead-push")>()),
  notify: async (_kv: unknown, _secret: unknown, p: { title: string; body: string; url: string }) => void pushes.push(p),
}));

const { submitEnquiry } = await import("@/lib/leads/enquiry-action");

const GOOD = { type: "portrait", name: "Dana Reyes", email: "dana@example.com", detail: "Jan, San Jose", message: "I need new headshots for LinkedIn." };
const send = async (fields: Record<string, string> = GOOD) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  const out = await submitEnquiry({ status: "idle" }, f);
  // Everything after the answer (the lead, the mails, the draft): waitUntil's work, run out here.
  while (ctx.work.length) await ctx.work.shift();
  return out;
};
const leadOf = async (email = GOOD.email) => (await findLead(kv as never, (await sealer(LEADS_KEY))!, email)).lead!;

let kv: FakeKV;
let gmail: { url: string; method: string; body?: string }[];
let told: string[];
let answer: () => unknown;
let sorted: string;
let gmailDown: boolean;
const ai = {
  run: async (model: string, input: unknown) => (
    told.push(JSON.stringify(input)), model.includes("bge") ? { data: [[1, 0, 0]] } : model.includes("llama-3.2") ? { response: sorted } : answer()
  ),
};

beforeEach(() => {
  forgetToken();
  forgetSignature();
  kv = new FakeKV();
  pushes.length = 0;
  gmail = [];
  told = [];
  gmailDown = false;
  sorted = "other";
  answer = () => ({ response: "Hi Dana,\n\nThanks for reaching out. Headshots are $400 and you can pick a date at juliangigola.com/book.\n\nBest," });
  ctx.env = {
    INBOX: kv,
    EMAIL: new FakeEmail(),
    LEADS_KEY,
    GCAL_OAUTH: GOOGLE_OAUTH,
    BOOKING_SECRET: "test-booking-secret",
    BOOKING_LOCK: fakeLock(new BookingLock({ storage: new FakeStore() } as never, {})),
    VAPID_KEY: "v",
    REPLY_DESK: "1",
    MAIL_DB: d1(),
    AI: ai,
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    gmail.push({ url, method, body: init?.body ? String(init.body) : undefined });
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    if (url.includes("/sendAs")) return Response.json({ sendAs: [{ isDefault: true, signature: "<b>Julian</b>" }] });
    if (url.includes("/drafts")) {
      if (gmailDown) return new Response("down", { status: 500 });
      return Response.json({ id: "d1", message: { id: "dm1", threadId: "t1", payload: { headers: [{ name: "To", value: GOOD.email }] } } });
    }
    return Response.json({});
  });
});

const posted = () => gmail.filter((g) => g.url.includes("/drafts") && g.method === "POST");

describe("a site inquiry with the reply desk on", () => {
  it("tags the lead, suggests the session and price, leaves one tracked Gmail draft logged as Claude's, and pings once", async () => {
    expect((await send()).status).toBe("sent");
    const lead = await leadOf();
    expect(lead.suggest).toEqual({ shoot: "Portrait or headshot", session: "Headshots", price: 400 });
    expect(posted()).toHaveLength(1);
    // Nothing sends: no call to drafts/send or messages/send.
    expect(gmail.some((g) => /\/send\b/.test(g.url))).toBe(false);
    const drafted = lead.events.find((e) => e.kind === "drafted");
    expect(drafted).toMatchObject({ ref: "d1", by: "claude", note: "Headshots, $400" });
    expect(eventSentence(drafted!)).toBe("Claude drafted in Gmail: Headshots, $400");
    // The inquiry and both mail lines survive the draft's write.
    expect(lead.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["inquiry", "mail", "mail", "drafted"]));
    expect(pushes).toEqual([expect.objectContaining({ title: "Draft ready", body: "Dana Reyes, Headshots" })]);
    // The draft is told the session the lead shows, and the draft asks how they found me (the form did not say).
    expect(told.join()).toContain("This inquiry reads as Headshots, $400.");
    const raw = JSON.parse(posted()[0].body!).message.raw as string;
    const mime = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
    expect(mime).toContain("X-JG-Track");
  });

  it("Gmail down: the suggestion stays, one New inquiry ping, and the form still says sent", async () => {
    gmailDown = true;
    expect((await send()).status).toBe("sent");
    expect((await leadOf()).suggest?.session).toBe("Headshots");
    expect(pushes).toEqual([expect.objectContaining({ title: "New inquiry" })]);
  });

  it("the model fails: a template draft still goes in, and the suggestion comes from the form", async () => {
    answer = () => {
      throw new Error("model down");
    };
    await send({ ...GOOD, type: "session", detail: "Studio digitals · Feb", message: "Agency asked for digitals." });
    expect(posted()).toHaveLength(1);
    expect((await leadOf()).suggest).toEqual({ shoot: "Portrait or headshot", session: "Studio digitals", price: 300 });
    expect(pushes.map((p) => p.title)).toEqual(["Draft ready"]);
  });

  it("a model's made-up price never reaches the lead", async () => {
    answer = () => ({ response: "Hi Dana,\n\nHeadshots are $99.\n\nBest," });
    await send();
    expect((await leadOf()).suggest?.price).toBe(400);
  });
});

describe("who it is and what it is", () => {
  it("someone listed on a client's lead: that client's records never reach the draft", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id("brand@example.com");
    const client: Lead = { ...applyLeadEvent(null, "brand@example.com", { event: { at: "2026-11-01T10:00:00Z", kind: "inquiry", ref: "msg:1" }, name: "Brand Co" }), stage: "Delivered", people: [{ name: "Ana Diaz", email: "ana@agency.com", role: "Art director" }] };
    await writeLead(kv as never, s, id, client);
    await kv.put(personKey(await s.id("ana@agency.com")), id);
    await send({ ...GOOD, name: "Ana Diaz", email: "ana@agency.com" });
    expect(posted()).toHaveLength(1);
    expect(told.join()).not.toMatch(/Gallery delivered|Stage:/);
  });

  it("a vague inquiry the sorter reads as a vendor: no draft, one New inquiry ping, no session on the lead", async () => {
    sorted = "vendor";
    await send({ ...GOOD, type: "other", message: "We can get your site to page one of Google." });
    expect(posted()).toEqual([]);
    expect(pushes.map((p) => p.title)).toEqual(["New inquiry"]);
    expect((await leadOf()).suggest).toEqual({ shoot: "Vendor or spam" });
  });

  it("a vague inquiry the sorter reads as a collaborator: drafted as one, with no price", async () => {
    sorted = "collab";
    await send({ ...GOOD, type: "other", message: "I am a stylist and would love to work together." });
    expect(posted()).toHaveLength(1);
    expect((await leadOf()).suggest).toEqual({ shoot: "Collaborator" });
    expect(told.join()).toContain("offering to assist or collaborate");
  });
});

describe("the reply desk off", () => {
  it("no draft, no model, one New inquiry ping as before, the suggestion still kept", async () => {
    ctx.env.REPLY_DESK = undefined;
    expect((await send()).status).toBe("sent");
    expect(posted()).toEqual([]);
    expect(told).toEqual([]);
    expect(pushes).toEqual([expect.objectContaining({ title: "New inquiry" })]);
    expect((await leadOf()).suggest?.session).toBe("Headshots");
  });
});

describe("suggestFor", () => {
  const of = (type: string, message: string, detail = "") => suggestFor({ type, detail, message }).suggest;
  it("reads a wedding and a brand job as by quote, with no price", () => {
    expect(of("session", "", "Weddings · June")).toEqual({ shoot: "Wedding", session: "Weddings" });
    expect(of("campaign", "Spring campaign for my brand")).toEqual({ shoot: "Campaign" });
    expect(of("other", "We are planning our wedding in May")).toEqual({ shoot: "Wedding", session: "Weddings" });
  });
  it("reads a musician's shoot as Portraits, and a plain portrait by its words", () => {
    expect(of("coverart", "Cover for my EP")).toEqual({ shoot: "Music artist", session: "Portraits", price: 600 });
    expect(of("portrait", "Graduation photos at SJSU")).toMatchObject({ session: "Graduation", price: 500 });
    expect(of("portrait", "Something moody")).toMatchObject({ session: "Portraits", price: 600 });
    expect(of("other", "Could you do a model test?")).toMatchObject({ session: "Model test" });
    expect(of("other", "Hello there")).toEqual({ shoot: "Other" });
  });
  it("ordinary wording does not pick the wrong session", () => {
    expect(of("other", "A photo shoot for our product launch")).toEqual({ shoot: "Brand or editorial" });
    expect(of("portrait", "Portraits, and I want all the digital files")).toMatchObject({ session: "Portraits" });
    expect(of("other", "Help me grow engagement on Instagram")).toEqual({ shoot: "Other" });
    expect(of("other", "Engagement photos in the fall")).toMatchObject({ session: "Weddings" });
    expect(of("other", "Agency needs my digitals")).toMatchObject({ session: "Studio digitals", price: 300 });
  });
});
