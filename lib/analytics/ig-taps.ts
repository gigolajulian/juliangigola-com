/* ── Instagram link taps ──────────────────────────────────────────
 * How often the website link on the Instagram profile was tapped, per day, from the Instagram API with
 * Instagram Login (`website_clicks`). The booking Worker's daily run (`igTaps` in `worker/index.ts`) is the only
 * thing that calls Meta; it keeps the numbers in the INBOX KV and /api/traffic only reads them (`readTaps`).
 *
 * Days are UTC dates (`2026-12-19` is 00:00 to 24:00 UTC), the same as the Visits by day bars: one 24 h window per
 * Meta call, because `total_value` has no daily split.
 *
 * KV keys (all in INBOX):
 *   ig:token         the refreshed 60-day token, {token, at, seed}. `seed` is a short hash of the IG_ACCESS_TOKEN secret it
 *                    was made from, so a secret Julian sets later wins over a stale refreshed copy.
 *   ig:taps:<date>   one day's taps as the value, {n, at} as metadata (`at` = when it was asked, ms), 60-day TTL.
 *                    A day asked before it ended is provisional and is asked again.
 *   ig:taps:status   {ok, at, reason?, refresh?}: reason is missing, invalid or error.
 *   ig:taps:ran      the UTC date of the last good run, so a second run the same day does nothing.
 * The token is only ever sent to Meta. It is never logged, returned or put in an error.
 * Calls go through `outbound` with no retry: each one is a subrequest of the hourly run, which has a budget.
 * ─────────────────────────────────────────────────────────────── */

import { outbound } from "../net";

const API = "https://graph.instagram.com";
const DAY_S = 86400;
const DAY_MS = DAY_S * 1000;

export const TOKEN_KEY = "ig:token";
export const STATUS_KEY = "ig:taps:status";
export const RAN_KEY = "ig:taps:ran";
/** Day keys are `ig:taps:2026-…`, so listing this prefix never returns the status or marker keys. */
export const DAY_PREFIX = "ig:taps:2";
export const DAYS = 28;
/** A token must be a day old to refresh, and lives 60 days: ask again after 20. */
export const REFRESH_AFTER_MS = 20 * DAY_MS;
/** Calls beyond yesterday and today per run. The free plan allows 50 subrequests (KV included) per run,
 *  and the hourly run spends some on its other jobs, so the first run catches up over a few days. */
export const BACKFILL_CAP = 8;
const TTL_S = 60 * DAY_S;

/** The slice of a KV namespace used here (the runtime's `KVNamespace` is not a global type in this repo's tsc). */
export type TapsKv = {
  get(key: string, type?: "json"): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number; metadata?: unknown }): Promise<void>;
  list<M = unknown>(options: { prefix: string }): Promise<{ keys: { name: string; metadata?: M }[] }>;
};
export type TapsEnv = { INBOX?: TapsKv; IG_ACCESS_TOKEN?: string };
export type TapsReason = "missing" | "invalid" | "error";
export type TapsStatus = { ok: boolean; at: string; reason?: TapsReason; refresh?: "ok" | "failed" };

/** Why a Meta call failed. Carries a reason, never the URL or the token. */
export class TapsFail extends Error {
  constructor(readonly reason: "invalid" | "error") {
    super(reason);
  }
}

export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const startS = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;

/** The last `n` UTC dates ending with today's, oldest first. */
export const lastDays = (now: Date, n = DAYS) => Array.from({ length: n }, (_, i) => dayOf(now.getTime() - (n - 1 - i) * DAY_MS));

/** Taps in the window [sinceSec, untilSec): one 24 h window by default. Empty data is 0. */
export async function fetchDay(token: string, sinceSec: number, untilSec = sinceSec + DAY_S): Promise<number> {
  const query = new URLSearchParams({
    metric: "website_clicks",
    metric_type: "total_value",
    period: "day",
    since: String(sinceSec),
    until: String(untilSec),
    access_token: token,
  });
  let res: Response;
  try {
    res = await outbound(`${API}/v23.0/me/insights?${query}`, { retry: false });
  } catch {
    throw new TapsFail("error");
  }
  const body = (await res.json().catch(() => null)) as {
    data?: { total_value?: { value?: unknown } }[];
    error?: { code?: number };
  } | null;
  if (!res.ok) throw new TapsFail(res.status === 400 || res.status === 401 || body?.error?.code === 190 ? "invalid" : "error");
  if (!Array.isArray(body?.data) || !body.data.length) return 0;
  const n = body.data[0]?.total_value?.value;
  if (typeof n !== "number" || !isFinite(n)) throw new TapsFail("error");
  return n;
}

type TokenRec = { token: string; at: number | null; seed: string };

/** First 8 hex digits of the secret's SHA-256: enough to tell one secret from another, not enough to use. */
async function seedOf(secret: string) {
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return [...new Uint8Array(sum).slice(0, 4)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The refreshed token in KV when it came from the current secret, else the secret itself (its age unknown). */
export async function loadToken(env: TapsEnv): Promise<TokenRec | null> {
  const secret = env.IG_ACCESS_TOKEN?.trim();
  if (!secret) return null;
  const seed = await seedOf(secret);
  const kept = (await env.INBOX?.get(TOKEN_KEY, "json").catch(() => null)) as Partial<TokenRec> | null;
  if (kept && kept.seed === seed && typeof kept.token === "string" && kept.token && typeof kept.at === "number")
    return { token: kept.token, at: kept.at, seed };
  return { token: secret, at: null, seed };
}

/** Swaps a token for a fresh 60-day one and keeps it in KV. Returns the new token, or null when Meta says no
 *  (a token under a day old, or one already expired): the old one stays. Never throws. */
export async function refreshToken(kv: TapsKv, cur: TokenRec, now: Date): Promise<string | null> {
  try {
    const res = await outbound(`${API}/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: cur.token })}`, {
      retry: false,
    });
    const body = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
    if (!res.ok || typeof body?.access_token !== "string" || !body.access_token) return null;
    await kv.put(TOKEN_KEY, JSON.stringify({ token: body.access_token, at: now.getTime(), seed: cur.seed } satisfies TokenRec));
    return body.access_token;
  } catch {
    return null;
  }
}

/** The days in KV that are final (asked after they ended), from one list call. */
async function finalDays(kv: TapsKv) {
  const out = new Set<string>();
  const { keys } = await kv.list<{ at?: number }>({ prefix: DAY_PREFIX });
  for (const k of keys) {
    const date = k.name.slice("ig:taps:".length);
    if (typeof k.metadata?.at === "number" && k.metadata.at >= (startS(date) + DAY_S) * 1000) out.add(date);
  }
  return out;
}

/** The daily run: refresh the token when it is old, ask Meta for yesterday and today (today as it stands, kept as
 *  provisional) and for up to BACKFILL_CAP days the cache lacks, newest first. Writes the status and returns it,
 *  or null when it already ran today. Never throws. */
export async function igTapsJob(env: TapsEnv, now = new Date()): Promise<TapsStatus | null> {
  const kv = env.INBOX;
  const today = dayOf(now.getTime());
  const status = async (s: Omit<TapsStatus, "at">) => {
    const full: TapsStatus = { ...s, at: now.toISOString() };
    await kv?.put(STATUS_KEY, JSON.stringify(full)).catch(() => {});
    return full;
  };
  if (!kv) return { ok: false, at: now.toISOString(), reason: "error" };
  let refresh: TapsStatus["refresh"];
  try {
    if ((await kv.get(RAN_KEY)) === today) return null;
    const cur = await loadToken(env);
    if (!cur) return await status({ ok: false, reason: "missing" });
    let token = cur.token;
    if (cur.at === null || now.getTime() - cur.at > REFRESH_AFTER_MS) {
      const fresh = await refreshToken(kv, cur, now);
      refresh = fresh ? "ok" : "failed";
      if (fresh) token = fresh;
    }
    const days = lastDays(now);
    const have = await finalDays(kv);
    const yesterday = days[DAYS - 2];
    const missing = days.filter((d) => d !== today && d !== yesterday && !have.has(d)).reverse().slice(0, BACKFILL_CAP);
    for (const date of [yesterday, today, ...missing]) {
      const since = startS(date);
      const until = Math.min(since + DAY_S, Math.floor(now.getTime() / 1000));
      if (until <= since) continue;
      const n = await fetchDay(token, since, until);
      await kv.put(`ig:taps:${date}`, String(n), { expirationTtl: TTL_S, metadata: { n, at: now.getTime() } });
    }
    await kv.put(RAN_KEY, today, { expirationTtl: 2 * DAY_S });
    return await status({ ok: true, ...(refresh ? { refresh } : {}) });
  } catch (e) {
    // The reason only: a Meta call's failure never carries the token (`TapsFail`), and nothing else is printed.
    const reason = e instanceof TapsFail ? e.reason : "error";
    console.error("ig taps", reason);
    return await status({ ok: false, reason, ...(refresh ? { refresh } : {}) });
  }
}

export type TapsReport = {
  status: "ok" | TapsReason;
  days: { date: string; taps: number | null }[];
  total7: number;
  total28: number;
  updatedAt: string | null;
};

/** What /api/traffic answers: the last 28 days from KV, null for a day never asked, and the job's last status.
 *  Reads KV only, never Meta. A KV failure is status "error", never a throw. */
export async function readTaps(kv: TapsKv | undefined, now = new Date()): Promise<TapsReport> {
  const dates = lastDays(now);
  const none = (status: TapsReport["status"], updatedAt: string | null = null): TapsReport => ({
    status,
    days: dates.map((date) => ({ date, taps: null })),
    total7: 0,
    total28: 0,
    updatedAt,
  });
  if (!kv) return none("error");
  try {
    const [{ keys }, raw] = await Promise.all([kv.list<{ n?: number }>({ prefix: DAY_PREFIX }), kv.get(STATUS_KEY, "json")]);
    const kept = new Map(keys.map((k) => [k.name.slice("ig:taps:".length), k.metadata?.n]));
    const days = dates.map((date) => {
      const n = kept.get(date);
      return { date, taps: typeof n === "number" ? n : null };
    });
    const sum = (rows: typeof days) => rows.reduce((s, d) => s + (d.taps ?? 0), 0);
    const st = raw as Partial<TapsStatus> | null;
    const status = !st ? "missing" : st.ok ? "ok" : st.reason === "invalid" || st.reason === "missing" ? st.reason : "error";
    return { status, days, total7: sum(days.slice(-7)), total28: sum(days), updatedAt: typeof st?.at === "string" ? st.at : null };
  } catch {
    return none("error");
  }
}
