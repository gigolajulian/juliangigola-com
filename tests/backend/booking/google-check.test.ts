import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/health/google/route";
import { forgetToken } from "@/lib/google";
import { SITE_SENDER } from "@/lib/google-health";
import { googleCheck } from "@/worker/index";

/* Hourly, the booking Worker asks the site whether hello@'s Google token works; at 9 AM Pacific it also asks
   whether the Gmail filters that sort the site's mail are still there. Problems mail hello@, never a token. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const KEY = "worker-key-for-tests";
const OAUTH = JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "refresh-for-tests" });
const LABELS = [
  { id: "L1", name: "Site" },
  { id: "L2", name: "Inquiries" },
  { id: "L3", name: "Booking" },
];
// The shape Gmail's API answers for the three live filters.
const FILTERS = [
  { criteria: { from: SITE_SENDER, subject: '"Site error"' }, action: { addLabelIds: ["L1"], removeLabelIds: ["INBOX"] } },
  { criteria: { from: SITE_SENDER, subject: "inquiry" }, action: { addLabelIds: ["L2"] } },
  { criteria: { from: SITE_SENDER, subject: '(-inquiry -"Site error")' }, action: { addLabelIds: ["L3"] } },
];

let token: Response | (() => Response);
let filters: unknown[];
let hits: string[];
beforeEach(() => {
  forgetToken();
  hits = [];
  token = () => Response.json({ access_token: "access-for-tests", expires_in: 3600 });
  filters = FILTERS;
  ctx.env = { WORKER_KEY: KEY, GCAL_OAUTH: OAUTH };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    hits.push(`${init?.method ?? "GET"} ${url}`);
    if (url.includes("oauth2")) return typeof token === "function" ? token() : token;
    if (url.endsWith("/labels")) return Response.json({ labels: LABELS });
    if (url.endsWith("/settings/filters")) return Response.json({ filter: filters });
    return Response.json({}, { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const call = (body: unknown = {}, auth = `Bearer ${KEY}`) =>
  POST(new Request("https://juliangigola.com/api/health/google", { method: "POST", headers: { authorization: auth }, body: JSON.stringify(body) }));
const problems = async (body?: unknown) => ((await (await call(body)).json()) as { problems: string[] }).problems;

describe("POST /api/health/google", () => {
  it("refuses anyone without the Worker's key", async () => {
    expect((await call({}, "Bearer wrong")).status).toBe(401);
    expect(hits).toEqual([]);
  });

  it("reads the labels hourly, and the filters only when asked, never writing", async () => {
    expect(await problems()).toEqual([]);
    expect(hits.filter((h) => h.includes("filters"))).toEqual([]);
    expect(await problems({ filters: true })).toEqual([]);
    expect(hits.filter((h) => h.includes("gmail")).every((h) => h.startsWith("GET "))).toBe(true);
  });

  it("names a refused token by Google's code, never a token", async () => {
    token = () => Response.json({ error: "invalid_grant" }, { status: 400 });
    const out = await problems();
    expect(out).toEqual([expect.stringContaining("invalid_grant")]);
    expect(JSON.stringify(out)).not.toMatch(/refresh-for-tests|access-for-tests/);
  });

  it("names each missing filter and each missing label", async () => {
    filters = FILTERS.slice(1);
    expect(await problems({ filters: true })).toEqual([expect.stringContaining('filter for "Site" is missing')]);
    // A filter that adds the label but no longer matches the site's mail does not count.
    filters = [{ ...FILTERS[0], criteria: { from: "someone@example.com", subject: '"Site error"' } }, ...FILTERS.slice(1)];
    expect(await problems({ filters: true })).toEqual([expect.stringContaining('"Site"')]);
    // Saved as one query instead of From and Subject: still found.
    filters = [{ criteria: { query: `from:(${SITE_SENDER}) subject:("Site error")` }, action: { addLabelIds: ["L1"] } }, ...FILTERS.slice(1)];
    expect(await problems({ filters: true })).toEqual([]);
    filters = FILTERS;
    LABELS.pop();
    expect(await problems({ filters: true })).toEqual(['Gmail label "Booking" is gone']);
    LABELS.push({ id: "L3", name: "Booking" });
  });
});

describe("googleCheck (Worker)", () => {
  const run = async (answer: () => Response | Promise<Response>, now = new Date("2026-12-10T20:00:00Z")) => {
    const sent: { to: string; subject: string; text: string }[] = [];
    const asked: unknown[] = [];
    const env = {
      WORKER_KEY: KEY,
      SITE: { fetch: async (_: string, init: RequestInit) => (asked.push(JSON.parse(String(init.body))), answer()) },
      CLIENT_EMAIL: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
    } as never;
    return { out: await googleCheck(env, now), sent, asked };
  };

  it("asks for the filters only at 9 AM Pacific, and mails nothing when all is well", async () => {
    const noon = await run(() => Response.json({ problems: [] }));
    expect(noon.asked).toEqual([{ filters: false }]);
    expect(noon.sent).toEqual([]);
    const nine = await run(() => Response.json({ problems: [] }), new Date("2026-12-10T17:00:00Z"));
    expect(nine.asked).toEqual([{ filters: true }]);
  });

  it("mails hello@ from book@ once per run, listing the problems", async () => {
    const { sent } = await run(() => Response.json({ problems: ["Google token: Error: Google token refused: invalid_grant"] }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual(expect.objectContaining({ to: "hello@juliangigola.com", subject: "Google check failed: 1 problem" }));
    expect(sent[0].text).toContain("invalid_grant");
  });

  it("only logs when the site does not answer: the page check reports that", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await run(() => new Response("", { status: 500 }))).sent).toEqual([]);
    expect((await run(() => Promise.reject(new Error("down")))).sent).toEqual([]);
  });
});
