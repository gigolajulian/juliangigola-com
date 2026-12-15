import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEmail, FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { desk } from "../desk-routes";
import { waitMail } from "@/lib/booking/waitlist";

/* The desk's "Send test" for the waitlist email (POST /api/leads/waitlist-test): one real mail to hello@ with sample
   values, "TEST: " on the subject, behind the admin gate, and no waitlist state touched. The mailer is a FakeEmail:
   no test sends real mail. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let mail: FakeEmail;
let kv: FakeKV;
// The waitlist lives in the booking lock's storage: a call into it would be a read or a write of waitlist state.
const lock = { idFromName: vi.fn(), get: vi.fn() };
beforeEach(() => {
  mail = new FakeEmail();
  kv = new FakeKV();
  lock.idFromName.mockClear();
  lock.get.mockClear();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY, CLIENT_EMAIL: mail, BOOKING_LOCK: lock };
});

describe("POST /api/leads/waitlist-test", () => {
  it("sends one mail to hello@ only, whatever the body names", async () => {
    const r = await desk("POST", "/waitlist-test", { body: { to: "someone@example.com", cc: ["x@example.com"], email: "y@example.com" } });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, to: "hello@juliangigola.com" });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].to).toBe("hello@juliangigola.com");
    expect(mail.sent[0]).not.toHaveProperty("cc");
    expect(mail.sent[0]).not.toHaveProperty("bcc");
  });

  it("puts TEST: on the real subject and sends the real template with sample values", async () => {
    await desk("POST", "/waitlist-test");
    const m = mail.sent[0] as { subject: string; text: string };
    expect(m.subject).toBe(`TEST: ${waitMail({ slug: "portraits" }).subject}`);
    expect(m.text).toContain("You asked me to tell you when a portraits time opens in ");
    expect(m.text).toContain("This is the only email I'll send about it.");
  });

  it("changes no waitlist state and writes nothing", async () => {
    await desk("POST", "/waitlist-test");
    expect(lock.idFromName).not.toHaveBeenCalled();
    expect(lock.get).not.toHaveBeenCalled();
    expect(kv.puts).toEqual([]);
  });

  it("refuses a request with no admin sign-in and sends nothing", async () => {
    for (const key of [null, "not-the-key"]) {
      const r = await desk("POST", "/waitlist-test", { key, body: { to: "someone@example.com" } });
      expect([401, 403]).toContain(r.status);
    }
    expect(mail.sent).toHaveLength(0);
    expect(lock.get).not.toHaveBeenCalled();
  });

  it("answers 502 when the mailer refuses, and 503 without one", async () => {
    mail.broken = true;
    expect((await desk("POST", "/waitlist-test")).status).toBe(502);
    delete ctx.env.CLIENT_EMAIL;
    expect((await desk("POST", "/waitlist-test")).status).toBe(503);
  });
});
