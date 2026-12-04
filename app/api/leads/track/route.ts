import { gate } from "@/lib/admin/gate";
import { lockOp } from "@/lib/booking/engine";
import { json, upstreamError } from "@/lib/http";
import { lookForBounce, worthLooking } from "@/lib/leads/mail/bounce";
import { lastHits, latestByLead, mailState, type TrackRecord } from "@/lib/leads/mail/track";

/* ── GET /api/leads/track: what the tracked emails did ────────────
 * `?t=<track>`: one email's record (drafted, sent, bounced), its raw opens and
 * clicks, and the state the desk shows (`mailState`: delivered after 10 min
 * with no bounce, an open only "likely"). In its first 15 minutes after the
 * send the read also looks in Gmail for a bounce itself (`lib/leads/mail/bounce.ts`),
 * so a bad address shows within a minute, not at the next ten-minute sync.
 * No `t`: each lead's latest tracked email by address, for the lead list's
 * dot and the status line. Behind the /admin gate.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

type Env = Parameters<typeof lockOp>[0] & { GCAL_OAUTH?: string };

/** The quick bounce look. Never throws: a Gmail hiccup leaves the record as it was, the sync looks again. */
async function lookNow(env: Env, r: TrackRecord) {
  if (!worthLooking(r)) return false;
  try {
    const { messageId, bounce } = await lookForBounce(env.GCAL_OAUTH, r.sent!);
    if (messageId && !r.sent!.messageId) await lockOp(env, "mailSent", { track: r.track, to: [r.to], ...r.sent!, messageId });
    if (bounce) await lockOp(env, "mailBounce", bounce);
    return !!(bounce || (messageId && !r.sent!.messageId));
  } catch (e) {
    console.error("track: bounce look", String(e));
    return false;
  }
}

export async function GET(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  const t = new URL(request.url).searchParams.get("t");
  try {
    if (t === null) {
      const { records } = await lockOp(g.env, "mailAll", null);
      const leads = Object.fromEntries(
        [...latestByLead(records)].map(([to, r]) => [to, { track: r.track, subject: r.subject, ...mailState(r, lastHits(r)) }]),
      );
      return json({ leads });
    }
    if (!/^[0-9a-f]{24}$/.test(t)) return json({ error: "Which email? ?t=<track>" }, 400);
    let read = await lockOp(g.env, "mailRead", t);
    if (!read.record) return json({ error: "No such tracked email." }, 404);
    if (await lookNow(g.env, read.record)) read = await lockOp(g.env, "mailRead", t);
    const { record, hits } = read;
    return json({ record, hits, state: mailState(record!, hits) });
  } catch (e) {
    return upstreamError("track: read", e, "Can't read tracking right now.");
  }
}
