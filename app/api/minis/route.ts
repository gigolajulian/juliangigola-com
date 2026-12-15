import { getCloudflareContext } from "@opennextjs/cloudflare";
import { liveHours } from "@/lib/booking/engine";
import { MINIS } from "@/lib/booking/minis";
import { minisOpen } from "@/lib/booking/slots";
import { lockOp } from "@/lib/lock/client";
import { json, limited, upstreamError } from "@/lib/http";

/* ── the mini sessions on sale, for the card on /book ─────────────
 * GET /api/minis answers { minis: MiniAnswer[] } (`lib/booking/slots.ts`): each upcoming mini with
 * its look, place, price and `left` of `total` starts. The times themselves come from
 * /api/slots?slug=<mini slug>. The list is empty until one is added to `MINIS`
 * (`lib/booking/minis.ts`), and then no calendar is read. Kept a minute in the colo's cache,
 * like /api/slots; a taken time is checked again before money moves.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const KEEP_S = 60;
const edge = () => (globalThis as { caches?: { default?: Cache } }).caches?.default;

export async function GET(request: Request) {
  if (!MINIS.length) return json({ minis: [] });
  const { env } = await getCloudflareContext({ async: true });
  if (!env.GCAL_OAUTH) return json({ error: "Not set up." }, 503);

  const cache = edge();
  const key = new Request("https://minis-cache.invalid/v1");
  const kept = cache && !new URL(request.url).searchParams.has("fresh") ? await cache.match(key).catch(() => undefined) : undefined;
  if (kept) return json(await kept.json());
  const busy = await limited(env.DOWNLOAD_LIMIT, "slots", request);
  if (busy) return busy;

  try {
    const [hours, held] = await Promise.all([
      liveHours(env),
      lockOp(env, "holds", null).then(
        (x) => x.held,
        () => [],
      ),
    ]);
    const answer = { minis: await minisOpen(env.GCAL_OAUTH, { kv: env.INBOX, hours, held }) };
    await cache?.put(key, Response.json(answer, { headers: { "cache-control": `max-age=${KEEP_S}` } })).catch(() => {});
    return json(answer);
  } catch (e) {
    return upstreamError("minis", e, "Could not reach the calendar.");
  }
}
