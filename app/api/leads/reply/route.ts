import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseWorker } from "@/lib/admin/vouch";
import { googleApi } from "@/lib/google";
import { json, upstreamError } from "@/lib/http";
import { backfillContacts } from "@/lib/leads/reply/contacts-sync";
import { backfillSent, replyDesk } from "@/lib/leads/reply/ingest";
import { sealerFor } from "@/lib/seal";

/* ── POST /api/leads/reply: the reply desk's backfill ─────────────
 * Called every ten minutes by the booking Worker's cron after the Gmail sync,
 * WORKER_KEY as the bearer. Indexes a few more of Julian's sent replies from
 * the last 3 years (`backfillSent` in `lib/leads/reply/ingest.ts`) until Gmail
 * has no more, then fills the Contacts list (`backfillContacts`: leads, and people in past mail). With REPLY_DESK off it answers `{ off: true }` and reads nothing.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const denied = await refuseWorker(request, env.WORKER_KEY);
  if (denied) return denied;
  const desk = replyDesk(env);
  if (!desk) return json({ off: true });
  const s = await sealerFor(env);
  if (!env.GCAL_OAUTH || !s) return json({ error: "Not set up." }, 503);
  let added = 0;
  let failure: unknown;
  try {
    added = await backfillSent(desk, s, (url) => googleApi(env.GCAL_OAUTH, url));
  } catch (e) {
    failure = e;
  }
  // Needs no Gmail, so a Gmail failure does not skip it; its own failure never hides the backfill's result.
  const contacts = env.INBOX ? await backfillContacts(desk, s, env.INBOX).catch((e) => (console.error("contacts backfill", String(e)), null)) : null;
  if (failure) return upstreamError("gmail", failure, "Reply backfill failed.");
  return json({ added, contacts });
}
