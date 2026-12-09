import { googleApi } from "@/lib/google";
import { GMAIL } from "./build";
import { header, type GmailMessage } from "./drafts";
import type { TrackRecord } from "./track";

/* ── a bounce, looked for right after a send ──────────────────────
 * The ten-minute Gmail sync finds bounces too (`lib/leads/sync/gmail-sync.ts`);
 * this is the plan's quick look, so a bad address shows within about a minute.
 * Ported from mail.py status: mailer-daemon or postmaster mail since the send
 * whose In-Reply-To or References names the sent Message-Id. Read when the
 * desk asks for an email in its first 15 minutes (`app/api/leads/track`).
 * ─────────────────────────────────────────────────────────────── */

/** How long after a send the desk's read looks for a bounce itself. */
export const LOOK_MS = 15 * 60_000;

/** Whether this email is fresh enough, and not yet known bounced, to look. */
export const worthLooking = (r: TrackRecord, now = Date.now()) => !!r.sent && !r.bounced && now - Date.parse(r.sent.at) < LOOK_MS;

/** The sent copy's Message-Id (read from Gmail when the record lacks it) and the bounce that names it, if any. */
export async function lookForBounce(secret: string | undefined, sent: NonNullable<TrackRecord["sent"]>) {
  const messageId =
    sent.messageId ??
    header(
      await googleApi<GmailMessage>(secret, `${GMAIL}/messages/${encodeURIComponent(sent.id)}?format=metadata&metadataHeaders=Message-ID`),
      "message-id",
    );
  if (!messageId) return { messageId: undefined, bounce: null };
  const after = Math.floor(Date.parse(sent.at) / 1000) - 60;
  const q = encodeURIComponent(`from:(mailer-daemon OR postmaster) after:${after}`);
  const { messages = [] } = await googleApi<{ messages?: { id: string }[] }>(secret, `${GMAIL}/messages?q=${q}&maxResults=10`);
  for (const { id } of messages) {
    const m = await googleApi<GmailMessage>(
      secret,
      `${GMAIL}/messages/${id}?format=metadata&metadataHeaders=In-Reply-To&metadataHeaders=References`,
    );
    const refs = `${header(m, "in-reply-to")} ${header(m, "references")}`.split(/\s+/).filter((r) => r.startsWith("<"));
    if (refs.some((r) => r.toLowerCase() === messageId.toLowerCase()))
      return {
        messageId,
        bounce: { refs, at: new Date(Number(m.internalDate) || Date.now()).toISOString(), reason: (m.snippet ?? "").slice(0, 300) },
      };
  }
  return { messageId, bounce: null };
}
