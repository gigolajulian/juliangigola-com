import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseWorker } from "@/lib/admin/vouch";
import { googleHealth } from "@/lib/google-health";
import { json } from "@/lib/http";

/* ── POST /api/health/google: is hello@'s Google token still good ──
 * Called hourly by the booking Worker's cron (`worker/index.ts`) with
 * WORKER_KEY as the bearer; anyone else gets a 401. `{ filters: true }`
 * (the 9 AM Pacific run) also checks hello@'s sorting filters. Answers
 * `{ problems }`; the Worker mails hello@ when there are any. See
 * `lib/google-health.ts`.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const denied = await refuseWorker(request, env.WORKER_KEY);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { filters?: unknown };
  if (!env.GCAL_OAUTH) return json({ problems: ["Google token: GCAL_OAUTH is not set on the site"] });
  return json({ problems: await googleHealth(env.GCAL_OAUTH, body.filters === true) });
}
