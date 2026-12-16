import { getCloudflareContext } from "@opennextjs/cloudflare";
import { parseAbandon } from "@/lib/booking/abandon";
import { recordAbandon } from "@/lib/leads/abandon";
import { personOf } from "@/lib/booking/waitlist";
import { SMALL_BODY, bodyOf, json, limited, limitedFor } from "@/lib/http";

/* ── POST /api/book/abandon: someone left the details step ────────
 * The picker beacons { slug, email, name?, phone?, slot?, source? } when a visitor on a paid session's "Your details"
 * leaves with their email typed (`components/booking/picker/use-abandon.ts`). It keeps a lead marked "left the
 * booking" (`lib/leads/abandon.ts`). Public and unseen, so the answer is { ok: true } whatever happened: it never says
 * whether an address is already known or was deleted. Rate limited per address and per person typed in, a filled
 * honeypot (`company`) keeps nothing, and a daily ceiling stops a flood.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "abandon", request);
  if (slow) return slow;

  const parsed = parseAbandon(await bodyOf(request, SMALL_BODY));
  if (!parsed.ok) return parsed.quiet ? json({ ok: true }) : json({ error: parsed.reason }, 400);
  const busy = await limitedFor(env.PUBLIC_WRITE_LIMIT, "abandon", await personOf(parsed.email));
  if (busy) return busy;

  const kept = await recordAbandon(env, parsed);
  if (kept === "failed") console.error("abandon not kept");
  return json({ ok: true });
}
