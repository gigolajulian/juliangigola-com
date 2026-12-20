import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BACKFILL_CAP,
  RAN_KEY,
  STATUS_KEY,
  TOKEN_KEY,
  fetchDay,
  igTapsJob,
  lastDays,
  readTaps,
  type TapsKv,
} from "@/lib/analytics/ig-taps";
import { resetBreakers } from "@/lib/net";
import { igTaps } from "@/worker/index";

/* The Instagram link taps (`lib/analytics/ig-taps.ts`): the Meta call and its window, the token's refresh, the daily
   run's status and backfill, and the report /api/traffic reads. Meta is never called: fetch is stubbed. The token
   must never reach a log, a status or a report. */

const SECRET = "IGAA-secret-token-for-tests";
const REFRESHED = "IGAA-refreshed-token-for-tests";
const NOW = new Date("2026-12-20T11:00:00Z"); // 3 AM Pacific
const DAY = 86400;

class FakeKv implements TapsKv {
  rows = new Map<string, { value: string; metadata?: unknown }>();
  puts: string[] = [];
  async get(key: string, type?: string) {
    const v = this.rows.get(key)?.value ?? null;
    return (type === "json" && v !== null ? JSON.parse(v) : v) as never;
  }
  async put(key: string, value: string, o?: { metadata?: unknown }) {
    this.puts.push(key);
    this.rows.set(key, { value, metadata: o?.metadata });
  }
  async list(o?: { prefix?: string }) {
    const keys = [...this.rows].filter(([k]) => k.startsWith(o?.prefix ?? "")).map(([name, r]) => ({ name, metadata: r.metadata }));
    return { keys, list_complete: true, cacheStatus: null } as never;
  }
}

let kv: FakeKv;
let calls: URL[];
let answer: (url: URL) => Response;
const taps = (n: number) => Response.json({ data: [{ name: "website_clicks", total_value: { value: n } }] });

beforeEach(() => {
  resetBreakers();
  kv = new FakeKv();
  calls = [];
  answer = () => taps(3);
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url);
    calls.push(u);
    return u.pathname.endsWith("/refresh_access_token") ? Response.json({ access_token: REFRESHED, expires_in: 5184000 }) : answer(u);
  });
});
afterEach(() => vi.unstubAllGlobals());

const insights = () => calls.filter((u) => u.pathname.endsWith("/me/insights"));
const refreshes = () => calls.filter((u) => u.pathname.endsWith("/refresh_access_token"));
const env = (extra = {}) => ({ INBOX: kv, IG_ACCESS_TOKEN: SECRET, ...extra });
const statusOf = () => JSON.parse(kv.rows.get(STATUS_KEY)!.value);
/** A refreshed token kept `ageDays` ago, from the current secret. */
async function keepToken(ageDays: number) {
  const seed = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SECRET))).slice(0, 4)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  kv.rows.set(TOKEN_KEY, { value: JSON.stringify({ token: "kept-token", at: NOW.getTime() - ageDays * DAY * 1000, seed }) });
}

describe("fetchDay", () => {
  it("reads the total, and 0 for empty data", async () => {
    answer = () => taps(7);
    expect(await fetchDay("t", 1000)).toBe(7);
    answer = () => Response.json({ data: [] });
    expect(await fetchDay("t", 1000)).toBe(0);
    answer = () => Response.json({});
    expect(await fetchDay("t", 1000)).toBe(0);
  });

  it("asks for one 24 h window of the total, with the token as a query parameter", async () => {
    await fetchDay("tok", 1_766_188_800);
    const q = insights()[0].searchParams;
    expect(insights()[0].origin + insights()[0].pathname).toBe("https://graph.instagram.com/v23.0/me/insights");
    expect(q.get("metric")).toBe("website_clicks");
    expect(q.get("metric_type")).toBe("total_value");
    expect(q.get("period")).toBe("day");
    expect(q.get("since")).toBe("1766188800");
    expect(Number(q.get("until")) - Number(q.get("since"))).toBe(DAY);
    expect(q.get("access_token")).toBe("tok");
  });

  it("calls 400, 401 and error code 190 invalid, anything else an error, without the token in the message", async () => {
    const fail = async (status: number, code?: number) => {
      answer = () => Response.json({ error: { code, message: "bad token tok" } }, { status });
      return fetchDay("tok", 1).catch((e) => e);
    };
    for (const e of [await fail(400), await fail(401), await fail(500, 190)]) expect(e).toMatchObject({ reason: "invalid" });
    for (const e of [await fail(500), await fail(429, 4)]) expect(e).toMatchObject({ reason: "error" });
    vi.stubGlobal("fetch", async () => {
      throw new Error("socket closed for https://graph.instagram.com/?access_token=tok");
    });
    const down = await fetchDay("tok", 1).catch((e) => e);
    expect(down).toMatchObject({ reason: "error" });
    expect(String(down.message)).not.toContain("tok");
  });
});

describe("igTapsJob", () => {
  it("is missing without a secret, invalid on a refused token, error on anything else", async () => {
    expect((await igTapsJob({ INBOX: kv }, NOW))?.reason).toBe("missing");
    expect(insights()).toHaveLength(0);
    expect(statusOf()).toMatchObject({ ok: false, reason: "missing" });
    answer = () => Response.json({ error: { code: 190 } }, { status: 400 });
    expect((await igTapsJob(env(), NOW))?.reason).toBe("invalid");
    answer = () => new Response("down", { status: 503 });
    expect((await igTapsJob(env(), NOW))?.reason).toBe("error");
    expect(statusOf()).toMatchObject({ ok: false, reason: "error" });
    expect(kv.rows.has(RAN_KEY)).toBe(false);
  });

  it("first run: asks yesterday, today so far, and backfills newest first up to the cap", async () => {
    const s = await igTapsJob(env(), NOW);
    expect(s).toMatchObject({ ok: true });
    expect(insights()).toHaveLength(2 + BACKFILL_CAP);
    const asked = insights().map((u) => Number(u.searchParams.get("since")));
    expect(asked[0]).toBe(Date.parse("2026-12-19T00:00:00Z") / 1000);
    expect(asked[1]).toBe(Date.parse("2026-12-20T00:00:00Z") / 1000);
    // Today is asked as it stands: until is now, not midnight.
    expect(Number(insights()[1].searchParams.get("until"))).toBe(NOW.getTime() / 1000);
    expect(Number(insights()[0].searchParams.get("until"))).toBe(asked[0] + DAY);
    expect(asked[2]).toBe(Date.parse("2026-12-18T00:00:00Z") / 1000);
    expect(kv.rows.get("ig:taps:2026-12-19")?.metadata).toMatchObject({ n: 3 });
    expect(kv.rows.get(RAN_KEY)?.value).toBe("2026-12-20");
  });

  it("backfills only what is missing, and asks a provisional day again", async () => {
    const days = lastDays(NOW);
    // Everything final but one old day, plus yesterday asked before it ended.
    for (const d of days.slice(0, -1)) {
      if (d === "2026-12-01") continue;
      const at = Date.parse(`${d}T00:00:00Z`) + 2 * DAY * 1000;
      kv.rows.set(`ig:taps:${d}`, { value: "1", metadata: { n: 1, at } });
    }
    kv.rows.set("ig:taps:2026-12-18", { value: "1", metadata: { n: 1, at: Date.parse("2026-12-18T20:00:00Z") } });
    await igTapsJob(env(), NOW);
    const asked = insights().map((u) => new Date(Number(u.searchParams.get("since")) * 1000).toISOString().slice(0, 10));
    expect(asked.sort()).toEqual(["2026-12-01", "2026-12-18", "2026-12-19", "2026-12-20"]);
  });

  it("does nothing a second time the same day", async () => {
    await igTapsJob(env(), NOW);
    calls.length = 0;
    expect(await igTapsJob(env(), new Date(NOW.getTime() + 3600e3))).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("keeps the days it has when a later call fails, and says error", async () => {
    let n = 0;
    answer = () => (++n === 3 ? new Response("x", { status: 500 }) : taps(2));
    const s = await igTapsJob(env(), NOW);
    expect(s).toMatchObject({ ok: false, reason: "error" });
    expect(kv.rows.has("ig:taps:2026-12-19")).toBe(true);
    expect(kv.rows.has("ig:taps:2026-12-20")).toBe(true);
    expect(kv.rows.has(RAN_KEY)).toBe(false);
  });

  it("is an error, not a throw, without the KV namespace or when KV breaks", async () => {
    expect(await igTapsJob({ IG_ACCESS_TOKEN: SECRET }, NOW)).toMatchObject({ ok: false, reason: "error" });
    kv.get = async () => {
      throw new Error("kv down");
    };
    expect(await igTapsJob(env(), NOW)).toMatchObject({ ok: false, reason: "error" });
  });
});

describe("token refresh", () => {
  it("refreshes a secret of unknown age on the first run, keeps the new token and uses it", async () => {
    await igTapsJob(env(), NOW);
    expect(refreshes()).toHaveLength(1);
    expect(refreshes()[0].searchParams.get("grant_type")).toBe("ig_refresh_token");
    expect(refreshes()[0].searchParams.get("access_token")).toBe(SECRET);
    expect(JSON.parse(kv.rows.get(TOKEN_KEY)!.value)).toMatchObject({ token: REFRESHED, at: NOW.getTime() });
    expect(insights().every((u) => u.searchParams.get("access_token") === REFRESHED)).toBe(true);
    expect(statusOf().refresh).toBe("ok");
  });

  it("does not refresh a token under 20 days old, and refreshes one older", async () => {
    await keepToken(19);
    await igTapsJob(env(), NOW);
    expect(refreshes()).toHaveLength(0);
    expect(insights()[0].searchParams.get("access_token")).toBe("kept-token");
    kv.rows.delete(RAN_KEY);
    await keepToken(21);
    await igTapsJob(env(), NOW);
    expect(refreshes()).toHaveLength(1);
    expect(refreshes()[0].searchParams.get("access_token")).toBe("kept-token");
  });

  it("keeps the old token when the refresh is refused, and still reads", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      calls.push(u);
      return u.pathname.endsWith("/refresh_access_token") ? Response.json({ error: { code: 190 } }, { status: 400 }) : taps(1);
    });
    await keepToken(25);
    const before = kv.rows.get(TOKEN_KEY)!.value;
    const s = await igTapsJob(env(), NOW);
    expect(s).toMatchObject({ ok: true, refresh: "failed" });
    expect(kv.rows.get(TOKEN_KEY)!.value).toBe(before);
    expect(insights()[0].searchParams.get("access_token")).toBe("kept-token");
  });

  it("ignores a kept token made from a secret that has since been replaced", async () => {
    kv.rows.set(TOKEN_KEY, { value: JSON.stringify({ token: "stale", at: NOW.getTime(), seed: "00000000" }) });
    await igTapsJob(env(), NOW);
    expect(refreshes()[0].searchParams.get("access_token")).toBe(SECRET);
  });
});

describe("the token never leaves", () => {
  it("is in no log line, status, kept day or report, only in the calls to Meta and the one kept copy", async () => {
    const logs: string[] = [];
    for (const m of ["log", "error", "warn", "info"] as const) vi.spyOn(console, m).mockImplementation((...a) => void logs.push(a.map(String).join(" ")));
    answer = () => Response.json({ error: { code: 190, message: `Invalid OAuth access token ${SECRET}` } }, { status: 400 });
    await igTapsJob(env(), NOW);
    await igTaps(env(), NOW);
    const report = JSON.stringify(await readTaps(kv, NOW));
    const kept = JSON.stringify([...kv.rows].filter(([k]) => k !== TOKEN_KEY));
    for (const text of [...logs, report, kept]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(REFRESHED);
    }
    vi.restoreAllMocks();
  });
});

describe("igTaps (the worker's slot)", () => {
  it("runs only in the 3 AM Pacific hour", async () => {
    await igTaps(env(), new Date("2026-12-20T12:00:00Z")); // 4 AM
    expect(calls).toHaveLength(0);
    await igTaps(env(), NOW);
    expect(insights().length).toBeGreaterThan(0);
  });
});

describe("readTaps", () => {
  it("lists 28 days, null for a day never asked, and sums 7 and 28", async () => {
    await igTapsJob(env(), NOW);
    const r = await readTaps(kv, NOW);
    expect(r.status).toBe("ok");
    expect(r.days).toHaveLength(28);
    expect(r.days.at(-1)).toEqual({ date: "2026-12-20", taps: 3 });
    expect(r.days[0]).toEqual({ date: "2026-11-23", taps: null });
    expect(r.total7).toBe(21);
    expect(r.total28).toBe(3 * (2 + BACKFILL_CAP));
    expect(r.updatedAt).toBe(NOW.toISOString());
  });

  it("keeps a real zero apart from a day not asked", async () => {
    answer = () => taps(0);
    await igTapsJob(env(), NOW);
    const r = await readTaps(kv, NOW);
    expect(r.days.at(-1)?.taps).toBe(0);
    expect(r.days[0].taps).toBeNull();
  });

  it("reports the job's reason, missing before any run, and error when KV fails or is absent", async () => {
    expect((await readTaps(kv, NOW)).status).toBe("missing");
    kv.rows.set(STATUS_KEY, { value: JSON.stringify({ ok: false, reason: "invalid", at: "x" }) });
    expect((await readTaps(kv, NOW)).status).toBe("invalid");
    kv.rows.set(STATUS_KEY, { value: JSON.stringify({ ok: false, reason: "weird", at: "x" }) });
    expect((await readTaps(kv, NOW)).status).toBe("error");
    kv.list = async () => {
      throw new Error("kv down");
    };
    const down = await readTaps(kv, NOW);
    expect(down).toMatchObject({ status: "error", total7: 0, total28: 0 });
    expect(down.days).toHaveLength(28);
    expect((await readTaps(undefined, NOW)).status).toBe("error");
  });
});
