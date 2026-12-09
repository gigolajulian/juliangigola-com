import { gate } from "@/lib/admin/gate";
import { lockOp } from "@/lib/lock/client";
import { bodyOf, json, upstreamError } from "@/lib/http";
import { recordLead } from "@/lib/leads/lead-store";
import { discardDraft, listDrafts, needsReauth, readDraft, saveDraft } from "@/lib/leads/mail/drafts";
import { newTrack, signTrack } from "@/lib/leads/mail/track";
import { errorText, logged, looksLikeEmail } from "@/lib/utils";

/* ── Gmail drafts from the lead desk ─────────────────────────────
 * POST `{ to, subject, text, replyTo?, track?, id? }` makes a real Gmail
 * draft on hello@ (or updates draft `id` in place), with his Gmail signature,
 * in the thread of `replyTo` (a Gmail message id) when given, and logs
 * "drafted" on the lead once per draft. GET `?id=` reads one draft and its
 * send record; GET alone lists hello@'s drafts for the drafts tracker.
 * DELETE `?id=` discards one. A draft that is sending or sent can't be
 * changed or discarded. A tracked draft (the default) is noted in the lock,
 * so the tracker keeps its opens and clicks and the Gmail sync can mark it
 * sent or bounced (`lib/leads/mail/track.ts`). Nothing here sends: sending is Julian's tap in the
 * app (phase 3), through the booking lock. Behind the /admin gate.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const reauth = () =>
  json(
    {
      error: "hello@ has to allow Gmail drafts once: node scripts/gsc-auth.mjs <client_secret.json> cal, signed in as hello@.",
      code: "reauth",
    },
    503,
  );
const fail = (label: string, e: unknown) => (needsReauth(e) ? reauth() : upstreamError(label, e, errorText(e)));
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v : undefined);

/** Refuses a change to a draft that has a send record (sending or sent), or when that can't be known. */
async function locked(env: Parameters<typeof lockOp>[0], id: string) {
  try {
    const { record } = await lockOp(env, "sendState", id);
    return record ? json({ error: record.state === "sent" ? "Already sent." : "Sending now.", record }, 409) : null;
  } catch (e) {
    console.error("draft: send state", String(e));
    return json({ error: "Can't check whether this draft is being sent. Try again." }, 503);
  }
}

export async function POST(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  if (!b) return json({ error: "Not JSON." }, 400);
  const to = str(b.to, 320)?.trim();
  const subject = str(b.subject, 300);
  const text = str(b.text, 20_000);
  const replyTo = b.replyTo === undefined ? undefined : str(b.replyTo, 64);
  const id = b.id === undefined ? undefined : str(b.id, 64);
  if (!to || !looksLikeEmail(to) || /[,;<>]/.test(to)) return json({ error: "One address in To." }, 400);
  if (!subject || !text) return json({ error: "A subject and a message." }, 400);
  if ((b.replyTo !== undefined && !replyTo) || (b.id !== undefined && !id)) return json({ error: "Bad replyTo or id." }, 400);

  try {
    let track: string | undefined;
    if (id) {
      const refused = await locked(g.env, id);
      if (refused) return refused;
      const was = await readDraft(g.env.GCAL_OAUTH, id);
      if (!was) return json({ error: "No such draft: sent from Gmail, or discarded." }, 404);
      track = was.track;
    }
    // On unless turned off, and kept across edits. No signing key, no tracking: the header and the pixel go together.
    if (b.track !== false) track ??= newTrack();
    else track = undefined;
    const mark = track ? ((await signTrack(g.env.BOOKING_SECRET, track)) ?? undefined) : undefined;
    if (!mark) track = undefined;
    let draft = await saveDraft(g.env.GCAL_OAUTH, { to, subject, text, replyTo, track, mark }, id);
    // Tracked only once noted: a lock that can't take it (down, or an older booking Worker) gets the draft saved
    // again untracked, so a client never gets a pixel or a link the tracker won't answer.
    if (track) {
      const noted = await lockOp(g.env, "mailDraft", {
        track,
        to: to.toLowerCase(),
        draftId: draft.id,
        threadId: draft.threadId,
        subject: subject.slice(0, 120),
      }).then(
        () => true,
        (e: unknown) => (console.error("draft: note tracking", String(e)), false),
      );
      if (!noted) draft = await saveDraft(g.env.GCAL_OAUTH, { to, subject, text, replyTo }, draft.id);
    }
    await recordLead(g.env, to, { event: { at: new Date().toISOString(), kind: "drafted", ref: draft.id, note: subject.slice(0, 120) } });
    return json({ draft }, id ? 200 : 201);
  } catch (e) {
    return fail("draft: save", e);
  }
}

export async function GET(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  const id = new URL(request.url).searchParams.get("id");
  try {
    if (!id) return json({ drafts: await listDrafts(g.env.GCAL_OAUTH) });
    const draft = await readDraft(g.env.GCAL_OAUTH, id);
    // A lock that will not answer is not "never sent": the desk would offer Send for a mail that may have gone.
    const state = await lockOp(g.env, "sendState", id).catch(logged("draft: send state", id));
    if (!state) return json({ error: "Can't check whether this draft is being sent. Try again." }, 503);
    const { record } = state;
    if (!draft && !record) return json({ error: "No such draft." }, 404);
    return json({ draft, send: record });
  } catch (e) {
    return fail("draft: read", e);
  }
}

export async function DELETE(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  const id = new URL(request.url).searchParams.get("id");
  if (!id || id.length > 64) return json({ error: "Which draft?" }, 400);
  const refused = await locked(g.env, id);
  if (refused) return refused;
  try {
    await discardDraft(g.env.GCAL_OAUTH, id);
    return json({ ok: true });
  } catch (e) {
    return fail("draft: discard", e);
  }
}
