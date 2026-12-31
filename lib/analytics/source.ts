import { sessionJson, sessionSet } from "@/lib/storage";

/* ── where a visit came from ─────────────────────────────────────
 * The first touch of a browser session: `utm_source` / `utm_medium` /
 * `utm_campaign` from the landing URL, else the referrer, else the in-app
 * browser, folded into five buckets. Kept in sessionStorage (`jg-source`,
 * this tab only, no cookie) and sent with the beacon (`click-beacon.tsx`),
 * the booking POSTs and the enquiry (`trailContext`). Nothing is read where
 * Do Not Track or Global Privacy Control is on.
 * ─────────────────────────────────────────────────────────────── */

export const SOURCES = ["ig", "site", "google", "direct", "other"] as const;
export type Source = (typeof SOURCES)[number];
export const isSource = (v: unknown): v is Source => (SOURCES as readonly unknown[]).includes(v);

/** A utm value as kept: trimmed, lowercase, only `[a-z0-9._-]`, at most 40 characters. */
export const cleanTag = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40) : "");

const TAG: Record<string, Source> = { ig: "ig", instagram: "ig", site: "site", google: "google" };

/** True for Instagram's in-app browser, which names itself in the User-Agent. */
export const inInstagramApp = (userAgent = "") => /Instagram/i.test(userAgent);

/** The server's pass over a page's bucket (`app/api/beacon`): a visit the page called direct, opened in Instagram's app, is Instagram.
    A utm_source or a referrer already won on the page, so only "direct" moves and the rule never counts a visit twice. */
export const withApp = (b: Source, userAgent = ""): Source => (b === "direct" && inInstagramApp(userAgent) ? "ig" : b);

/** The bucket for a visit: a utm_source wins, then the referrer's host, then an in-app browser (Instagram's user agent). */
export function bucketOf(utmSource: unknown, referrer = "", userAgent = ""): Source {
  const tag = cleanTag(utmSource);
  if (tag) return TAG[tag] ?? "other";
  let host = "";
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {}
  if (host) {
    if (/(^|\.)instagram\.com$/.test(host)) return "ig";
    // Gemini lives on Google's domain: an AI answer, not a search, so it keeps its own name (`from`).
    if (host === "gemini.google.com") return "other";
    if (/(^|\.)google\.[a-z.]+$/.test(host)) return "google";
    return /(^|\.)juliangigola\.com$/.test(host) ? "site" : "other";
  }
  return withApp("direct", userAgent);
}

/** The site behind an "other" visit, so ChatGPT is not lost among them: its utm_source, else the referrer's host. */
export function fromOf(utmSource: unknown, referrer = ""): string {
  const tag = cleanTag(utmSource);
  if (tag) return tag;
  try {
    return cleanTag(new URL(referrer).hostname);
  } catch {
    return "";
  }
}

/** `b` the bucket; `m` and `c` the utm_medium and utm_campaign, "" when there are none; `f` the site, only on "other". */
export type Touch = { b: Source; m: string; c: string; f?: string };
const KEY = "jg-source";
let mem: Touch | null = null;
let fresh = false;

const off = () =>
  navigator.doNotTrack === "1" || !!navigator.globalPrivacyControl || /^\/(admin|api)(\/|$)/.test(location.pathname);

/** This session's first touch: read from storage, else taken from the URL in front of the visitor (call it on landing).
    Null where tracking is off. */
export function touch(): Touch | null {
  if (typeof window === "undefined" || off()) return null;
  if (mem) return mem;
  const kept = sessionJson<Touch>(KEY);
  if (kept && isSource(kept.b)) return (mem = { b: kept.b, m: cleanTag(kept.m), c: cleanTag(kept.c), ...(kept.b === "other" && cleanTag(kept.f) ? { f: cleanTag(kept.f) } : {}) });
  const q = new URLSearchParams(location.search);
  mem = { b: bucketOf(q.get("utm_source"), document.referrer, navigator.userAgent), m: cleanTag(q.get("utm_medium")), c: cleanTag(q.get("utm_campaign")) };
  const from = mem.b === "other" ? fromOf(q.get("utm_source"), document.referrer) : "";
  if (from) mem.f = from;
  sessionSet(KEY, JSON.stringify(mem));
  fresh = true;
  return mem;
}

/** True once per session: the first beacon after the first touch was taken, which counts one visit. */
export const takeFresh = () => {
  const f = fresh;
  fresh = false;
  return f;
};

/** The booking POSTs' fields: `{ source: "ig" }`, `{ source: "other", cameFrom: "chatgpt.com" }`, or nothing. */
export const sourceField = (): { source?: Source; cameFrom?: string } => {
  const t = touch();
  return t ? { source: t.b, ...(t.f ? { cameFrom: t.f } : {}) } : {};
};

/* ── the traffic tab's rows ───────────────────────────────────────
 * Analytics Engine rows grouped by source and kind, folded into one line per
 * bucket: visits (a view row that started a session), then the funnel steps.
 * ─────────────────────────────────────────────────────────────── */

export type SourceCounts = { visits: number; book: number; time: number; pay: number; paid: number };
export type SourceRow = { src: string; kind: string; step: string; n: number | string };

const empty = (): SourceCounts => ({ visits: 0, book: 0, time: 0, pay: 0, paid: 0 });

export function foldSources(rows: SourceRow[]): Record<Source, SourceCounts> {
  const out = Object.fromEntries(SOURCES.map((s) => [s, empty()])) as Record<Source, SourceCounts>;
  for (const r of rows) {
    if (!isSource(r.src)) continue;
    const key = r.kind === "view" ? "visits" : r.step;
    if (key in out[r.src]) out[r.src][key as keyof SourceCounts] += Math.round(Number(r.n)) || 0;
  }
  return out;
}
