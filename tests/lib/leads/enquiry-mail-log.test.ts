import { describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, LEADS_KEY, leadOf } from "../../backend/fakes";

/* The contact form logs its two mails (the copy to hello@, the visitor's "got it") in one lead write after the
   answer, not two awaited writes to the same key that each wait out KV's one-write-a-second retry (audit 15). */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown>, after: [] as Promise<unknown>[] }));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: async () => ({ env: ctx.env, cf: { country: "US" }, ctx: { waitUntil: (p: Promise<unknown>) => ctx.after.push(p) } }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.9", host: "localhost:3000" }) }));
const { submitEnquiry } = await import("@/lib/leads/enquiry-action");

describe("submitEnquiry's mail log", () => {
  it("puts both mails on the lead in one write, after the answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const kv = new FakeKV();
    ctx.env = { INBOX: kv, LEADS_KEY, EMAIL: new FakeEmail(), CLIENT_EMAIL: new FakeEmail() };
    const f = new FormData();
    for (const [k, v] of Object.entries({ type: "portrait", name: "QA Test", email: "qa@example.com", detail: "Oct", message: "Hello." }))
      f.append(k, v);
    expect((await submitEnquiry({ status: "idle" }, f)).status).toBe("sent");
    await Promise.all(ctx.after);
    const lead = await leadOf(kv, "qa@example.com");
    expect(lead?.events.filter((e) => e.kind === "mail").map((e) => e.mail?.kind)).toEqual(["inquiry", "got-it"]);
    expect(kv.puts.filter((k) => k.startsWith("lead:"))).toHaveLength(2);
  });
});
