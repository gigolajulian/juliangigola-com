import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseWorker } from "@/lib/admin/vouch";
import { sendAbandonMails } from "@/lib/leads/abandon";
import { foldFound } from "@/lib/leads/found";
import { json } from "@/lib/http";

/* ── POST /api/leads/abandon: the follow-up to someone who left the booking page ──
 * Called by the booking Worker's ten-minute cron (`worker/index.ts`), with WORKER_KEY as the bearer. Answers
 * { off: true } and sends nothing unless the Worker var ABANDON_MAIL_ON is "1". See `lib/leads/abandon.ts`.
 * First it puts the "How did you find me?" answers on their leads (`lib/leads/found.ts`), whatever that var says.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const denied = await refuseWorker(request, env.WORKER_KEY);
  if (denied) return denied;
  await foldFound(env);
  return json(await sendAbandonMails(env));
}
