import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseWorker } from "@/lib/admin/vouch";
import { googleApi } from "@/lib/google";
import { json, upstreamError } from "@/lib/http";
import { backfillContacts } from "@/lib/leads/reply/contacts-sync";
import { findLead } from "@/lib/leads/lead-store";
import { backfillSent, replyDesk, resortOpen } from "@/lib/leads/reply/ingest";
import { sealerFor } from "@/lib/seal";

/* ── POST /api/leads/reply: the reply desk's backfill ─────────────
 * Called every ten minutes by the booking Worker's cron after the Gmail sync,
 * WORKER_KEY as the bearer. Once, first, it sorts the open mail again (`resortOpen`). Indexes a few more of Julian's sent replies from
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
  // Once: old labels on open mail catch up with the sorter. Its failure must not block the backfill.
  const resorted = env.INBOX
    ? await resortOpen(desk, s, async (email) => !!(await findLead(env.INBOX!, s, email)).lead).catch((e) => (console.error("reply resort", String(e)), null))
    : null;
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
  return json({ added, contacts, resorted });
}
