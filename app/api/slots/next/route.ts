import { getCloudflareContext } from "@opennextjs/cloudflare";
import { liveHours } from "@/lib/booking/engine";
import { lockOp } from "@/lib/lock/client";
import { EVENTS } from "@/lib/booking/rules";
import { SESSIONS } from "@/lib/booking/catalog";
import { busyBetween, startsFor } from "@/lib/booking/slots";
import { DAY_MS } from "@/lib/time-zone";
import { json, limited, upstreamError, NO_STORE } from "@/lib/http";

/* ── the next open time of each session /book can book online ─────
 * GET /api/slots/next answers { next: { [session slug]: ISO start | null }, at }.
 * A session is online when it has a `cal` (weddings and events are on request and are left out).
 * Same engine and horizon as /api/slots (130 days), but one free/busy read serves every
 * type. Kept five minutes at the edge: a display line, not a booking; a time is checked
 * again before money moves (`openNow`). No personal data. Off (503) until GCAL_OAUTH is set.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const REACH = 130 * DAY_MS;
const KEEP_S = 300;
const edge = () => (globalThis as { caches?: { default?: Cache } }).caches?.default;
const PUBLIC_CACHE = { ...NO_STORE, "cache-control": `public, max-age=${KEEP_S}, s-maxage=${KEEP_S}` };

export async function GET(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  if (!env.GCAL_OAUTH) return json({ error: "Not set up." }, 503);

  const cache = edge();
  const key = new Request("https://slots-cache.invalid/v2/next");
  const kept = cache ? await cache.match(key).catch(() => undefined) : undefined;
  if (kept) return Response.json(await kept.json(), { headers: PUBLIC_CACHE });
  const busy = await limited(env.DOWNLOAD_LIMIT, "slots", request);
  if (busy) return busy;

  // Session slug to its event's rule; the catalog's `cal` is "juliangigola/<event>".
  const rules = Object.values(SESSIONS).flatMap((s) => {
    const rule = s.cal ? EVENTS[s.cal.split("/")[1]] : undefined;
    return rule ? [[s.slug, rule] as const] : [];
  });
  const now = Date.now();
  const to = now + REACH;
  const next: Record<string, string | null> = {};
  try {
    const [hours, held] = await Promise.all([
      liveHours(env),
      lockOp(env, "holds", null).then(
        (x) => x.held,
        () => [],
      ),
    ]);
    // One read wide enough for every type's buffers, as `openStarts` pads it for one.
    const all = await busyBetween(
      env.GCAL_OAUTH,
      now - Math.max(...rules.map(([, r]) => (r.before ?? 0) * 6e4)),
      to + Math.max(...rules.map(([, r]) => (r.length + r.after) * 6e4)),
      env.INBOX,
    );
    for (const [slug, rule] of rules) {
      const first = startsFor(rule, [...all, ...held], now, to, now, hours)[0];
      next[slug] = first === undefined ? null : new Date(first).toISOString();
    }
  } catch (e) {
    return upstreamError("slots-next", e, "Could not reach the calendar.");
  }
  const answer = { next, at: new Date(now).toISOString() };
  await cache?.put(key, Response.json(answer, { headers: { "cache-control": `max-age=${KEEP_S}` } })).catch(() => {});
  return Response.json(answer, { headers: PUBLIC_CACHE });
}
