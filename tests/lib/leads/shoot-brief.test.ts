import { beforeEach, describe, expect, it, vi } from "vitest";
import { asksFor, briefLines, takeBrief } from "@/lib/leads/shoot-brief";
import { briefPlan } from "@/lib/leads/brief-plan";
import { applyLeadEvent } from "@/lib/leads/leads";
import { FakeEmail, FakeKV, LEADS_KEY, leadOf, reply } from "../../backend/fakes";

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown>, after: [] as Promise<unknown>[] }));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: async () => ({ env: ctx.env, cf: {}, ctx: { waitUntil: (p: Promise<unknown>) => ctx.after.push(p) } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.9", host: "localhost:3000" }) }));
const { submitEnquiry } = await import("@/lib/leads/enquiry-action");

const FULL = {
  session: "Portraits",
  place: "San Jose studio",
  wear: "Texture and fur",
  looks: "Two",
  when: "In the next month",
  link: "cosmos.so/noor/winter",
};
const PICKS = ["01", "02", "03", "04", "05"].map((n) => `/work/fleece/${n}.jpg`);

describe("takeBrief", () => {
  it("keeps only the answers a question offers", () => {
    expect(takeBrief(JSON.stringify(FULL))).toEqual(FULL);
    expect(takeBrief(JSON.stringify({ session: "<script>", place: "Outdoors", extra: "x" }))).toEqual({ place: "Outdoors" });
  });
  it("drops what the session does not ask", () => {
    expect(asksFor("Weddings")).toEqual(["session", "place", "when"]);
    expect(takeBrief(JSON.stringify({ ...FULL, session: "Consultation", link: "" }))).toEqual({ session: "Consultation" });
    expect(takeBrief(JSON.stringify({ ...FULL, session: "Weddings", link: "" }))).toEqual({ session: "Weddings", when: "In the next month" });
    expect(takeBrief(JSON.stringify({ session: "Weddings", place: "City hall" }))).toEqual({ session: "Weddings", place: "City hall" });
  });
  it("is nothing for an empty, broken or answerless post", () => {
    for (const raw of ["", "{", "null", "[]", "{}", '{"link":"  "}', '{"session":3}']) expect(takeBrief(raw)).toBeUndefined();
  });
});

describe("briefPlan", () => {
  it("fills the plan: call sheet, brief, four picks, the board", () => {
    expect(briefPlan(FULL, PICKS)).toEqual({
      brief: "Two looks. Texture and fur. In the next month.",
      refs: PICKS.slice(0, 4),
      cosmos: "https://cosmos.so/noor/winter",
      sheet: { place: "Studio, San Jose", bring: "Texture and fur" },
    });
  });
  it("leaves out what they were not sure of, and a link that is no board", () => {
    expect(briefPlan({ place: "Not sure yet", looks: "Not sure yet", link: "pinterest.com/x" })).toBeUndefined();
  });
  it("never writes over a plan the lead has", () => {
    const at = "2026-12-22T00:00:00.000Z";
    const first = applyLeadEvent(null, "a@b.co", { event: { at, kind: "inquiry", ref: "1" }, plan: { brief: "Mine" } });
    expect(applyLeadEvent(first, "a@b.co", { event: { at, kind: "inquiry", ref: "2" }, plan: { brief: "Theirs" } }).plan).toEqual({ brief: "Mine" });
  });
});

describe("submitEnquiry with a brief", () => {
  let kv: FakeKV, email: FakeEmail;
  beforeEach(() => {
    kv = new FakeKV();
    email = new FakeEmail();
    ctx.env = { INBOX: kv, EMAIL: email, ASSETS: { fetch: async () => reply("jpeg", 200, { "content-type": "image/jpeg" }) }, LEADS_KEY };
  });
  const send = (over: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ type: "session", detail: "Portraits", name: "Noor Vale", email: "noor@example.com", ...over })) f.append(k, v);
    return submitEnquiry({ status: "idle" }, f);
  };
  const msg = () => kv.row([...kv.data.keys()].find((k) => k.startsWith("msg:"))!);
  // the lead is written after the answer
  const lead = async () => (await Promise.all(ctx.after), leadOf(kv, "noor@example.com"));

  it("needs no message, and lands in the inbox, the email and the lead's plan", async () => {
    expect((await send({ brief: JSON.stringify(FULL), picks: PICKS.join("\n") })).status).toBe("sent");
    expect((await msg()).message).toBe(briefLines(FULL));
    expect(email.sent[0].text).toContain("Wardrobe: Texture and fur");
    expect((await lead())?.plan).toEqual(briefPlan(FULL, PICKS));
  });
  it("keeps their words first", async () => {
    await send({ message: "For my acting site.", brief: JSON.stringify({ session: "Portraits" }) });
    expect((await msg()).message).toBe("For my acting site.\n\nSession: Portraits");
  });
  it("without a brief the message is still required and no plan is made", async () => {
    expect((await send({ brief: "{}" })).errors).toHaveProperty("message");
    await send({ message: "Hello" });
    expect((await lead())?.plan).toBeUndefined();
  });
});
