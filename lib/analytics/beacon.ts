import { cleanTag, isSource, type Source } from "@/lib/analytics/source";

/* ── beacon ───────────────────────────────────────────────────────
 * The site's click-and-scroll beacon and the Worker's check on it, for
 * `components/analytics/click-beacon.tsx`, `app/api/beacon` and `app/api/seo`.
 * Sent when the page is left: the path, the scroll depth and up to
 * MAX_CLICKS presses. No cookie, no id, no IP.
 *
 * Analytics Engine columns:
 *   blob1 path · blob2 'view' | 'click' · blob3 what was pressed · blob4 device
 *   double1 x · double2 y (in windows from the top, so > 1 is below the fold)
 *   double3 scroll depth reached, 0 to 1
 * A funnel step is a row of its own: blob2 'event' · blob3 the step (EVENTS)
 * · blob5 the session slug, once per page view. No name, no email, no amount.
 * With a first touch (`lib/analytics/source.ts`): blob6 its bucket · blob7 utm_medium
 * · blob8 utm_campaign, on views and events. A view that began a session has blob5 'new'.
 * A view that began a session also carries, when known: blob9 country (two letters) · blob10 city · blob11 region,
 * from Cloudflare's own placing of the request (`placeOf`), never the address; and blob12 'app' when it opened in
 * Instagram's in-app browser. Real visits only: a bot's user agent writes no place.
 * Every row since 2026-12-23 has double4 1: my own browsers stopped sending then (`lib/analytics/own.ts`), so
 * /admin reads only those rows (`COUNTED`) and the mixed ones before them age out on their own.
 * ─────────────────────────────────────────────────────────────── */

export const BEACON_DATASET = "jg_beacon";
/** SQL for the rows written since my own visits were left out. */
export const COUNTED = "double4 = 1";
export const MAX_CLICKS = 50;
const DEVICES = ["desktop", "tablet", "phone"] as const;
export const MAX_EVENTS = 10;
/** The booking and contact funnel, in order: a paid session opened, a time picked, the deposit step, paid; a note started, sent; the planner on /contact answered, its brief sent. */
export const EVENTS = ["book", "time", "pay", "paid", "contact", "sent", "plan", "plansent"] as const;
export type FunnelEvent = (typeof EVENTS)[number];
const SLUG = /^[a-z0-9-]{0,30}$/;
const PATH = /^\/[\w\-/.#]{0,200}$/;

// `v`: the first beacon of a page view. A tab hidden and shown again sends
// its later clicks with `v: false`, so the view is counted once.
// `s` the session's first-touch bucket, `um` / `uc` its utm medium and campaign, `ns` 1 on the beacon that starts a session.
export type Beacon = {
  p: string;
  v: boolean;
  d: number;
  dev: (typeof DEVICES)[number];
  c: [number, number, string][];
  e?: [FunnelEvent, string][];
  s?: Source;
  um?: string;
  uc?: string;
  ns?: 1;
};

/** User agents that are not a person: the Traffic tab's bot count and the places the beacon records both go by this. */
export const BOT_UA = /bot|crawl|spider|curl|wget|python|headless|go-http|node|axios|fetch|extended|agent|preview|scan|^$/i;

const word = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 40) : "");

/** `[country, city, region]` from Cloudflare's geo for a real visitor, else null (no geo in local dev, an unknown or Tor country, a bot). */
export function placeOf(cf: { country?: unknown; city?: unknown; region?: unknown } | undefined, userAgent: string | null): [string, string, string] | null {
  const country = word(cf?.country).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country) || country === "XX" || country === "T1" || BOT_UA.test(userAgent ?? "")) return null;
  return [country, word(cf?.city), word(cf?.region)];
}

const unit = (n: unknown, max = 1) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max;

/** The beacon if it is well formed, else null. Pages the public never sees are refused. */
export function parseBeacon(body: unknown): Beacon | null {
  const b = body as Partial<Beacon> | null;
  if (!b || typeof b.p !== "string" || !PATH.test(b.p) || /^\/(admin|api)(\/|$)/.test(b.p)) return null;
  if (typeof b.v !== "boolean" || !unit(b.d) || !DEVICES.includes(b.dev as Beacon["dev"]) || !Array.isArray(b.c) || b.c.length > MAX_CLICKS)
    return null;
  const c = b.c.filter((k): k is [number, number, string] => Array.isArray(k) && unit(k[0]) && unit(k[1], 50) && typeof k[2] === "string");
  const e = (Array.isArray(b.e) ? b.e : [])
    .filter((k): k is [FunnelEvent, string] => Array.isArray(k) && EVENTS.includes(k[0]) && typeof k[1] === "string" && SLUG.test(k[1]))
    .slice(0, MAX_EVENTS);
  return {
    p: b.p,
    v: b.v,
    d: b.d as number,
    dev: b.dev as Beacon["dev"],
    c: c.map(([x, y, l]) => [x, y, l.slice(0, 40)]),
    ...(e.length ? { e } : {}),
    ...(isSource(b.s) ? { s: b.s, um: cleanTag(b.um), uc: cleanTag(b.uc), ...(b.ns === 1 ? { ns: 1 as const } : {}) } : {}),
  };
}
