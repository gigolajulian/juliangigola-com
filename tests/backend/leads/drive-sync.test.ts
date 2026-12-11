import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/leads/sheet/route";
import { forgetToken } from "@/lib/google";
import { recordLead } from "@/lib/leads/lead-store";
import { folderName, wantsFolder } from "@/lib/leads/sync/drive-sync";
import { FakeKV, LEADS_KEY, leadOf } from "../fakes";

/* Drive filing rides the Sheet cron: a folder per lead from Call booked on, Meet's files moved
   into 01 Consult, a crew drive at Confirmed. Nothing is ever shared: no permissions call. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const SECRET = "worker-key-for-tests";
const OAUTH = JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r" });
const call = () =>
  POST(new Request("https://juliangigola.com/api/leads/sheet", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }));

let kv: FakeKV;
let sent: { url: string; method: string; body: string }[];
let n: number;
let drive403: boolean;
beforeEach(() => {
  forgetToken();
  kv = new FakeKV();
  sent = [];
  n = 0;
  drive403 = false;
  ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    const method = init?.method ?? "GET";
    sent.push({ url, method, body: String(init?.body) });
    if (url.includes("sheets.googleapis")) return Response.json({ spreadsheetId: "S1" });
    if (url.includes("/drive/v3/drives")) return drive403 ? Response.json({}, { status: 403 }) : Response.json({ id: "CREW" });
    if (url.includes("/calendar/v3/")) {
      return Response.json({ items: [{ end: { dateTime: "2026-12-12T19:00:00Z" }, attachments: [{ fileId: "REC" }, { fileId: "NOTES" }] }] });
    }
    if (method === "GET" && url.includes("/files/")) return Response.json({ parents: ["MEET"] });
    if (method === "PATCH") return drive403 ? Response.json({}, { status: 403 }) : Response.json({ id: "x" });
    return Response.json({ id: `F${++n}` });
  });
});
afterEach(() => vi.unstubAllGlobals());

const booked = () =>
  recordLead(ctx.env as never, "myah@example.com", {
    event: { at: "2026-12-10T10:00:00Z", kind: "call", ref: "bk1", note: "Consultation" },
    name: "Myah",
    kind: "consultation",
    when: "2026-12-12T18:30:00Z",
  });

describe("Drive filing", () => {
  it("names folders by person, shoot type and month, and starts at Call booked", () => {
    expect(folderName({ name: "Myah", kind: "studio-portraits", when: "2026-12-12T18:30:00Z", firstAt: "2026-11-01" })).toBe(
      "Myah - Studio Portraits 2026-12",
    );
    expect(wantsFolder({ stage: "Inquiry" })).toBe(false);
    expect(wantsFolder({ stage: "Call booked" })).toBe(true);
    expect(wantsFolder({ stage: "Lost" })).toBe(false);
  });

  it("makes the folder once, files the consult's Meet files, and shares nothing", async () => {
    vi.setSystemTime(new Date("2026-12-13T00:00:00Z"));
    await booked();
    const out = await (await call()).json();
    expect(out.drive).toEqual({ folders: 1, filed: 2, crews: 0 });
    const lead = await leadOf(kv, "myah@example.com");
    expect(lead?.drive?.folder).toBe("F2");
    expect(lead?.drive?.consult).toBe("F3");
    const moves = sent.filter((s) => s.method === "PATCH").map((s) => s.url);
    expect(moves).toHaveLength(2);
    expect(moves[0]).toContain("/files/REC?addParents=F3&removeParents=MEET");
    expect(sent.some((s) => s.url.includes("permissions"))).toBe(false);

    // Next run: no second folder, the files already in 01 Consult stay put.
    sent = [];
    expect((await (await call()).json()).drive.folders).toBe(0);
    expect(sent.filter((s) => s.url.includes("/drive/v3/files") && s.method === "POST")).toEqual([]);
    vi.useRealTimers();
  });

  it("makes a crew drive at Confirmed, and skips Drive-scope steps until consent is given", async () => {
    vi.setSystemTime(new Date("2026-12-13T00:00:00Z"));
    await booked();
    await recordLead(ctx.env as never, "myah@example.com", { event: { at: "2026-12-13T00:00:00Z", kind: "stage" }, stage: "Confirmed" });
    drive403 = true;
    expect((await (await call()).json()).drive).toEqual({ folders: 1, filed: 0, crews: 0 });
    expect((await leadOf(kv, "myah@example.com"))?.drive?.crew).toBeUndefined();
    drive403 = false;
    expect((await (await call()).json()).drive).toMatchObject({ folders: 0, crews: 1 });
    expect((await leadOf(kv, "myah@example.com"))?.drive?.crew).toBe("CREW");
    expect(sent.some((s) => s.url.includes("permissions"))).toBe(false);
    vi.useRealTimers();
  });
});
