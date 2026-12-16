import { refuseWorker } from "@/lib/admin/vouch";
import { sealedStore } from "@/lib/kv";
import { leadSummaries } from "@/lib/leads/lead-store";
import { pingReplyOwed } from "@/lib/leads/reply-owed";
import { json } from "@/lib/http";

/* ── POST /api/leads/owed: ping the inquiries he owes a reply ──────
 * Called hourly by the booking Worker's cron (`worker/index.ts`) with WORKER_KEY as the bearer.
 * See `lib/leads/reply-owed.ts`.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env, seal, kv } = await sealedStore();
  const denied = await refuseWorker(request, env.WORKER_KEY);
  if (denied) return denied;
  if (!kv || !seal) return json({ error: "Not set up." }, 503);
  const now = Date.now();
  const { leads } = await leadSummaries(kv, seal, now);
  return json({ pinged: await pingReplyOwed(kv, env.VAPID_KEY, leads, now) });
}
