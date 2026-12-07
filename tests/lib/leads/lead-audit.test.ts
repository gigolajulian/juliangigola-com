import { beforeEach, describe, expect, it, vi } from "vitest";
import { patchLead } from "../../../lib/leads/lead-patch";
import { sealer } from "@/lib/seal";
import { writeLead } from "../../../lib/leads/lead-store";
import { applyLeadEvent, type Lead } from "../../../lib/leads/leads";
import { csvCell, readLog } from "@/lib/leads/activity-log";
import { FakeKV, LEADS_KEY } from "../../backend/fakes";

/* Leads, audit of 2026-12-07 (6, 7, 16, 17): edits that never reached the log, Julian's own draft read as client news,
   negative amounts sent to the Sheet as text, and a mail route that always said it logged. Fake people only. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../../backend/fakes")).cloudflareMock(ctx));

const s = (await sealer(LEADS_KEY))!;
const EMAIL = "maya@example.com";
const inquiry = (): Lead =>
  applyLeadEvent(null, EMAIL, { event: { at: "2026-11-01T10:00:00Z", kind: "inquiry", ref: "msg:1" }, name: "Maya Ortiz" });

describe("patchLead's activity log", () => {
  let kv: FakeKV;
  let id: string;
  beforeEach(async () => {
    kv = new FakeKV();
    id = await s.id(EMAIL);
    await writeLead(kv as never, s, id, inquiry());
  });
  it("logs a people edit and a ticked task", async () => {
    await patchLead(kv as never, s, { id, people: [{ email: "mom@example.com", name: "Mom" }] });
    await patchLead(kv as never, s, { id, tasks: [{ id: "t1", text: "Send the moodboard" }] });
    await patchLead(kv as never, s, { id, tasks: [{ id: "t1", text: "Send the moodboard", doneAt: "x" }] });
    const log = await readLog(kv as never, s, id);
    expect(log.some((e) => e.kind === "edit" && e.note === "people")).toBe(true);
    expect(log.filter((e) => e.kind === "task").map((e) => e.ref)).toEqual(["task:t1"]);
  });
});

describe("a draft Julian saves", () => {
  it("is a line on the lead, not news: it stays snoozed, archived and read", () => {
    const quiet: Lead = { ...inquiry(), unread: false, archivedAt: "2026-10-01T00:00:00Z", snoozeUntil: "2099-01-01T00:00:00Z" };
    const next = applyLeadEvent(quiet, EMAIL, { event: { at: "2026-11-02T10:00:00Z", kind: "drafted", ref: "d1", note: "Hi" } });
    expect(next).toMatchObject({ unread: false, archivedAt: "2026-10-01T00:00:00Z", snoozeUntil: "2099-01-01T00:00:00Z" });
    expect(next.events.at(-1)?.kind).toBe("drafted");
  });
  it("to an address with no lead yet is not an unread inquiry", () => {
    expect(applyLeadEvent(null, "new@example.com", { event: { at: "2026-11-02T10:00:00Z", kind: "drafted", ref: "d2" } }).unread).toBe(false);
  });
});

describe("csvCell", () => {
  it("sends a negative amount as a number, and still defuses a string that starts with a formula sign", () => {
    expect(csvCell(-120)).toBe("-120");
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
  });
});

describe("POST /api/leads/mail when the lead write fails", () => {
  it("answers 500 and logged: false", async () => {
    const { POST } = await import("@/app/api/leads/mail/route");
    // No LEADS_KEY: nothing can be sealed, so the write fails.
    ctx.env = { INBOX: new FakeKV(), WORKER_KEY: "wk" };
    const res = await POST(
      new Request("https://juliangigola.com/api/leads/mail", {
        method: "POST",
        headers: { authorization: "Bearer wk" },
        body: JSON.stringify({ email: "c@example.com", subject: "S", kind: "reminder" }),
      }),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ logged: false });
  });
});
