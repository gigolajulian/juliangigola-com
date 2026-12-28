import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, LEADS_KEY, leadOf } from "../../backend/fakes";
import { BRAND_SOURCE, brandEnquiry } from "@/lib/leads/brand-inquiry";
import { sourceGroup } from "@/lib/leads/source";
import { formCategory } from "@/lib/leads/reply/sort";

/* The brand campaign inquiry (/brand-inquiry) through the contact form's own action: same honeypot, cooldown and mails,
   with its extra answers folded into the enquiry and its lead sourced "brand campaign". Mail is a fake; nothing is sent. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown>, ip: "203.0.113.7", after: [] as Promise<unknown>[] }));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: async () => ({ env: ctx.env, cf: { country: "US" }, ctx: { waitUntil: (p: Promise<unknown>) => ctx.after.push(p) } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": ctx.ip, host: "localhost:3000" }) }));

const { submitEnquiry } = await import("@/lib/leads/enquiry-action");

const GOOD = {
  form: "brand",
  type: "campaign",
  name: "Ana Reyes",
  email: "ana@acme.studio",
  org: "Acme Studio",
  role: "Creative director",
  campaign: "Spring lookbook for a footwear line, ten looks, studio and street.",
  timeline: "Shoot in April 2027",
  budget: "$15k to $50k",
  message: "Happy to send the deck.",
};
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const send = (fields: Record<string, string> = GOOD) => submitEnquiry({ status: "idle" }, form(fields));

let kv: FakeKV, email: FakeEmail, client: FakeEmail;
beforeEach(() => {
  kv = new FakeKV();
  email = new FakeEmail();
  client = new FakeEmail();
  ctx.after = [];
  ctx.ip = `203.0.113.${Math.floor(Math.random() * 250)}`;
  ctx.env = { INBOX: kv, EMAIL: email, CLIENT_EMAIL: client, LEADS_KEY };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
const msgs = () => [...kv.data.keys()].filter((k) => k.startsWith("msg:"));

describe("brandEnquiry", () => {
  const read = (o: Record<string, string>) => (k: string) => o[k] ?? "";

  it("folds company, role, timeline and budget into the enquiry, campaign first", () => {
    const { values, errors, company } = brandEnquiry(read(GOOD));
    expect(errors).toEqual({});
    expect(company).toBe("Acme Studio");
    expect(values.type).toBe("campaign");
    expect(values.detail).toBe("Acme Studio · Creative director · Timeline: Shoot in April 2027 · Budget: $15k to $50k");
    expect(values.message).toBe(
      [
        `Campaign: ${GOOD.campaign}`,
        "Message: Happy to send the deck.",
        "Company: Acme Studio\nRole: Creative director\nTimeline: Shoot in April 2027\nBudget: $15k to $50k",
      ].join("\n\n"),
    );
  });

  it("needs name, company, email, campaign and timeline; role, budget and message are optional", () => {
    expect(Object.keys(brandEnquiry(read({})).errors).sort()).toEqual(["campaign", "email", "name", "org", "timeline"]);
    const { errors, values } = brandEnquiry(read({ ...GOOD, role: "", budget: "", message: "" }));
    expect(errors).toEqual({});
    expect(values.detail).toBe("Acme Studio · Timeline: Shoot in April 2027");
    expect(values.message).not.toMatch(/Role:|Budget:|Message:/);
  });

  it("takes every budget the dial offers, and the old ranges from a page opened before it", () => {
    for (const budget of ["$500", "$20,000", "$50,000+", "Not sure yet", "Under $5k", "$5k to $15k", "$15k to $50k", "$50k and up"])
      expect(brandEnquiry(read({ ...GOOD, budget })).values.detail.split(" · ").at(-1)).toBe(`Budget: ${budget}`);
  });

  it("drops a budget that is not one of those offered, and a bad email is refused", () => {
    expect(brandEnquiry(read({ ...GOOD, budget: "<script>" })).values.detail).not.toContain("Budget");
    expect(brandEnquiry(read({ ...GOOD, email: "nope" })).errors.email).toBeTruthy();
  });

  it("keeps a newline out of the one-line fields", () => {
    expect(brandEnquiry(read({ ...GOOD, org: "Acme\r\nBcc: x@example.com" })).company).toBe("Acme Bcc: x@example.com");
  });
});

describe("submitEnquiry from /brand-inquiry", () => {
  it("answers the honeypot with success and stores nothing", async () => {
    expect((await send({ ...GOOD, company: "Spam LLC" })).status).toBe("sent");
    expect(kv.puts).toEqual([]);
    expect(email.sent).toEqual([]);
    expect(client.sent).toEqual([]);
  });

  it.each(["name", "email", "org", "campaign", "timeline"])("rejects a missing %s, storing and mailing nothing", async (missing) => {
    const res = await send({ ...GOOD, [missing]: "" });
    expect(res.status).toBe("error");
    expect(Object.keys(res.errors!)).toEqual([missing]);
    expect(res.values).toMatchObject({ type: "campaign" });
    expect(kv.puts).toEqual([]);
    expect(email.sent).toEqual([]);
    expect(client.sent).toEqual([]);
  });

  it("stores a campaign enquiry whose detail and body carry the extra answers", async () => {
    expect((await send()).status).toBe("sent");
    expect(msgs()).toHaveLength(1);
    const row = await kv.row(msgs()[0]);
    expect(row).toMatchObject({ type: "campaign", name: "Ana Reyes", email: "ana@acme.studio", read: false });
    expect(row.detail).toBe("Acme Studio · Creative director · Timeline: Shoot in April 2027 · Budget: $15k to $50k");
    expect(row.message).toContain(`Campaign: ${GOOD.campaign}`);
    expect(row.message).toContain("Message: Happy to send the deck.");
    expect(row.message).toContain("Company: Acme Studio");
    expect(formCategory(row.type)).toBe("brand");
  });

  it("makes the lead with source 'brand campaign', its company, the campaign as the snippet and kind campaign", async () => {
    await send();
    await Promise.all(ctx.after);
    const lead = await leadOf(kv, "ana@acme.studio");
    expect(lead).toMatchObject({ name: "Ana Reyes", stage: "Inquiry", kind: "campaign", company: "Acme Studio", source: "brand campaign" });
    expect(lead?.source).toBe(BRAND_SOURCE);
    expect(lead?.snippet).toMatch(/^Campaign: Spring lookbook/);
    // Numbers and the Sheet group by this, and it is not folded into another source.
    expect(sourceGroup(lead?.source)).toBe("brand campaign");
  });

  it("takes the source from the form, not from what the browser claims", async () => {
    await send({ ...GOOD, source: "Instagram" });
    await Promise.all(ctx.after);
    expect((await leadOf(kv, "ana@acme.studio"))?.source).toBe("brand campaign");
  });

  it("a plain contact post is untouched: no company, its own source", async () => {
    await submitEnquiry({ status: "idle" }, form({ type: "portrait", name: "QA", email: "qa@example.com", detail: "Oct", message: "Hi.", source: "Google" }));
    await Promise.all(ctx.after);
    const lead = await leadOf(kv, "qa@example.com");
    expect(lead?.source).toBe("Google");
    expect(lead?.company).toBeUndefined();
  });

  it("mails hello@ the whole brief and sends the sender the fixed got-it note, both logged on the lead", async () => {
    await send();
    await Promise.all(ctx.after);
    expect(email.sent).toHaveLength(1);
    const m = email.sent[0] as { to: string; subject: string; text: string };
    expect(m.to).toBe("contact@juliangigola.com");
    expect(m.subject).toMatch(/^Campaign inquiry · Ana Reyes · Acme Studio/);
    expect(m.text).toContain("Details: Acme Studio · Creative director · Timeline: Shoot in April 2027 · Budget: $15k to $50k");
    expect(m.text).toContain("Company: Acme Studio");
    expect(client.sent).toHaveLength(1);
    expect(client.sent[0]).toMatchObject({ to: { email: "ana@acme.studio" }, subject: "Got your note" });
    // Fixed text: nothing typed goes back out.
    expect(client.sent[0].text).not.toContain("Acme");
    expect(client.sent[0].text).not.toContain("lookbook");
    const lead = await leadOf(kv, "ana@acme.studio");
    expect(lead?.events.filter((e) => e.kind === "mail").map((e) => e.mail?.kind)).toEqual(["inquiry", "got-it"]);
  });

  it("holds a second brief from the same sender inside five minutes, with a mailto", async () => {
    expect((await send()).status).toBe("sent");
    const again = await send();
    expect(again).toMatchObject({ status: "error", message: expect.stringMatching(/write again in 5 minutes/) });
    expect(again.mailto).toMatch(/^mailto:contact@juliangigola\.com\?subject=campaign/);
    expect(msgs()).toHaveLength(1);
    expect(client.sent).toHaveLength(1);
  });

  it("still says sent when both mails fail: the stored copy is the record", async () => {
    email.broken = true;
    client.broken = true;
    expect((await send()).status).toBe("sent");
    expect(msgs()).toHaveLength(1);
  });
});
