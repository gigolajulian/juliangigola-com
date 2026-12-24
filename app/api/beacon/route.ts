import { getCloudflareContext } from "@opennextjs/cloudflare";
import { parseBeacon, placeOf } from "@/lib/analytics/beacon";
import { inInstagramApp, withApp } from "@/lib/analytics/source";
import { NO_STORE, textOf } from "@/lib/http";

/* ── beacon ───────────────────────────────────────────────────────
 * Where `click-beacon.tsx` sends a page view's clicks and scroll depth.
 * Written to Analytics Engine (`BEACON`), which costs nothing to write and
 * keeps three months; /admin's SEO tab reads it back. Always 204, whatever
 * arrives, so a bad beacon tells a script nothing.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const done = () => new Response(null, { status: 204, headers: NO_STORE });

export async function POST(request: Request) {
  const text = await textOf(request, 8_000);
  if (text === null) return done();
  let b;
  try {
    b = parseBeacon(JSON.parse(text));
  } catch {
    return done();
  }
  const { env, cf } = await getCloudflareContext({ async: true });
  if (!b || !env.BEACON) return done();
  // 120 beacons a minute per address (DOWNLOAD_LIMIT); past it the writes are dropped, still 204, so a flood fills nothing.
  if (env.DOWNLOAD_LIMIT && !(await env.DOWNLOAD_LIMIT.limit({ key: `beacon:${request.headers.get("cf-connecting-ip") ?? "unknown"}` })).success)
    return done();

  // A first touch adds blob6 to 8 (`lib/analytics/beacon.ts`); a view that began the session says so in blob5.
  // The page's "direct" becomes Instagram here when the user agent is Instagram's app (`withApp`).
  const ua = request.headers.get("user-agent") ?? "";
  const touch = b.s ? [withApp(b.s, ua), b.um ?? "", b.uc ?? ""] : [];
  // A session's first view also carries its country, city and region (blob9 to 11, never the address) and blob12 'app'.
  const place = placeOf(cf, ua);
  const app = inInstagramApp(ua) ? "app" : "";
  const where = b.ns ? (place ? [...place, app] : app ? ["", "", "", app] : []) : [];
  if (b.v) env.BEACON.writeDataPoint({ indexes: [b.p], blobs: [b.p, "view", "", b.dev, ...(b.s ? [b.ns ? "new" : "", ...touch, ...where] : [])], doubles: [0, 0, b.d, 1] });
  for (const [x, y, label] of b.c) {
    env.BEACON.writeDataPoint({ indexes: [b.p], blobs: [b.p, "click", label, b.dev], doubles: [x, y, b.d, 1] });
  }
  for (const [name, slug] of b.e ?? []) {
    env.BEACON.writeDataPoint({ indexes: [b.p], blobs: [b.p, "event", name, b.dev, slug, ...touch], doubles: [0, 0, b.d, 1] });
  }
  return done();
}
