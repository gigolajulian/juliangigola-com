import { lockOp, type LockEnv } from "@/lib/lock/client";
import { recordLead, type LeadStore } from "@/lib/leads/lead-store";
import { saveDraft, type Draft } from "./drafts";
import type { MailFile } from "./build";
import { newTrack, signTrack } from "./track";

/* ── one Gmail draft, tracked, logged on the lead ────────────────
 * The core of POST /api/leads/draft, shared with the campaign batch
 * (`app/api/leads/campaign`). Nothing here sends.
 * ─────────────────────────────────────────────────────────────── */

export type DraftEnv = LockEnv & LeadStore & { GCAL_OAUTH?: string; BOOKING_SECRET?: string };
export type DraftMail = { to: string; subject: string; text: string; replyTo?: string; file?: MailFile };

/**
 * Saves the draft (new, or `id` updated in place) with tracking on unless `tracked` is false, keeping `track`
 * across edits, and logs "drafted" on the lead with `note` (the subject by default) and `paper`, the number of the quote or invoice on it ("" for an ordinary mail).
 */
export async function makeDraft(
  env: DraftEnv,
  mail: DraftMail,
  o: { id?: string; track?: string; tracked?: boolean; note?: string; paper?: string; by?: "claude" } = {},
): Promise<Draft> {
  const { to, subject, text, replyTo, file } = mail;
  // On unless turned off, and kept across edits. No signing key, no tracking: the header and the pixel go together.
  let track = o.tracked === false ? undefined : (o.track ?? newTrack());
  const mark = track ? ((await signTrack(env.BOOKING_SECRET, track)) ?? undefined) : undefined;
  if (!mark) track = undefined;
  let draft = await saveDraft(env.GCAL_OAUTH, { to, subject, text, replyTo, file, track, mark }, o.id);
  // Tracked only once noted: a lock that can't take it (down, or an older booking Worker) gets the draft saved
  // again untracked, so a client never gets a pixel or a link the tracker won't answer.
  if (track) {
    const noted = await lockOp(env, "mailDraft", {
      track,
      to: to.toLowerCase(),
      draftId: draft.id,
      threadId: draft.threadId,
      subject: subject.slice(0, 120),
    }).then(
      () => true,
      (e: unknown) => (console.error("draft: note tracking", String(e)), false),
    );
    if (!noted) draft = await saveDraft(env.GCAL_OAUTH, { to, subject, text, replyTo, file }, draft.id);
  }
  await recordLead(env, to, {
    event: { at: new Date().toISOString(), kind: "drafted", ref: draft.id, note: (o.note ?? subject).slice(0, 120), paper: o.paper ?? "", ...(o.by ? { by: o.by } : {}) },
  });
  return draft;
}
