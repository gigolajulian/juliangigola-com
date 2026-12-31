import { sealedGate } from "@/lib/admin/gate";
import { isAdminEmail } from "@/lib/admin/access";
import { refuseHuman } from "@/lib/admin/vouch";
import { lockOp } from "@/lib/lock/client";
import { bodyOf, json, statusOf, upstreamError } from "@/lib/http";
import { leadHistory } from "@/lib/leads/lead-view";
import { readLead } from "@/lib/leads/lead-store";
import { ratesForDrafts } from "@/lib/leads/own-store";
import { saveDraft as saveGmailDraft } from "@/lib/leads/mail/drafts";
import { examplesById, openMail, type HeldDraft, type OpenMail } from "@/lib/leads/reply/desk";
import { askFound, draftReply, saveDraft } from "@/lib/leads/reply/draft";
import { embed, replyDesk } from "@/lib/leads/reply/ingest";
import { unmark } from "@/lib/leads/reply/rules";
import { addExample, listMail, setState } from "@/lib/leads/reply/store";
import { photoPriceFor } from "@/lib/leads/reply/photo-price";
import { errorText, logged } from "@/lib/utils";

/* ── /api/leads/desk: the reply screen (reply desk step 4) ───────
 * GET: the desk's mail, newest first, not-a-lead left out.
 * POST `{ id, do }`:
 * - "open": the email, its draft and what the draft learned from. A draft is
 *   written the first time it is opened (neurons only when he looks), never
 *   for vendor mail or mail already answered or filed.
 * - "redraft": a fresh draft (with a few lines from the sender's lead, when they have one). "not_lead": files it.
 * - "send" `{ text }`: his edited text, marks taken out, into a Gmail draft in
 *   the email's thread with his signature (the lead desk's own path,
 *   `lib/leads/mail`), sent once through the booking lock. The Gmail draft id
 *   is kept on the row before the send, so a retry or a second tab updates and
 *   sends that same draft: never two emails. Then the mail is replied and the
 *   pair becomes an example. The lead's stage moves as for any sent mail: the
 *   Gmail sync logs "replied".
 *   SAFETY, until Julian says otherwise: only to his own addresses (hello@ or
 *   ADMIN_EMAILS), refused here for anyone else. Only his own sign-in sends.
 * With REPLY_DESK off every verb answers 404 and the desk hides its tab.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const OFF = () => json({ error: "The reply desk is off." }, 404);
const DOS = ["open", "redraft", "not_lead", "send"] as const;

async function deskGate(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g;
  const desk = replyDesk(g.env);
  return desk ? { ...g, desk } : { error: OFF() };
}
type Gate = Extract<Awaited<ReturnType<typeof deskGate>>, { desk: unknown }>;

export async function GET(request: Request) {
  const g = await deskGate(request);
  if (g.error) return g.error;
  // The list carries no drafts: each is opened on its own.
  return json({ mail: await listMail(g.desk.db, g.s) });
}

/** The draft as the desk shows it, with the exchanges it was written from. */
const shown = async (g: Gate, m: OpenMail, draft: HeldDraft | null) =>
  json({ mail: { ...m, draft: undefined }, draft, learned: draft ? await examplesById(g.desk.db, g.s, draft.learned) : [] });

async function redraft(g: Gate, m: OpenMail) {
  // What his records say about a returning client goes into the prompt; a failed lookup drafts without it.
  // The sender's own lead only: a stylist listed on a client's lead must not get that client's history or amounts.
  const lead = await g.s.id(m.body.from).then((id) => readLead(g.kv, g.s, id)).catch(logged("desk: history"));
  const history = lead ? leadHistory(lead) : "";
  const photo = await photoPriceFor(g.kv, g.s, m.body, m.category);
  const d = await draftReply(g.desk, g.s, m.body, m.category, undefined, await ratesForDrafts(g.kv, g.s), history || undefined, photo);
  if (!d) return null;
  // Asked once, on the first reply, while the desk only knows they wrote.
  if (lead && (!lead.source || lead.source === "Email") && !lead.events.some((e) => e.kind === "replied")) d.text = askFound(d.text, m.body, m.category);
  // A Gmail draft already made for this email is kept, so a send after the redraft still reuses it.
  const held: HeldDraft = m.draft?.gmail ? { ...d, gmail: m.draft.gmail } : d;
  await saveDraft(g.desk.db, g.s, m.id, held);
  return held;
}

export async function POST(request: Request) {
  const g = await deskGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  const id = typeof b?.id === "string" && b.id.length <= 200 ? b.id : "";
  const what = DOS.find((d) => d === b?.do);
  if (!id || !what) return json({ error: "Which email, and what to do?" }, 400);
  const m = await openMail(g.desk.db, g.s, id);
  if (!m) return json({ error: "No such email." }, 404);

  if (what === "not_lead") {
    await setState(g.desk.db, id, "not_lead");
    return json({ ok: true });
  }
  if (what === "open") {
    const fresh = !m.draft && (m.state === "new" || m.state === "drafted");
    return shown(g, m, fresh ? await redraft(g, m) : m.draft);
  }
  if (what === "redraft") {
    if (m.state === "replied") return json({ error: "Already answered." }, 409);
    const d = await redraft(g, m);
    return d ? shown(g, m, d) : json({ error: "No draft for vendor mail." }, 409);
  }
  return send(request, g, m, b?.text);
}

async function send(request: Request, g: Gate, m: OpenMail, raw: unknown) {
  const no = await refuseHuman(request, g.env, "Only Julian's own sign-in can send. Open the desk at juliangigola.com/admin.");
  if (no) return no;
  if (m.state === "replied") return json({ status: "sent", again: true });
  // The recipient is the stored sender, never anything in the request. Before any Gmail call, so a refusal leaves no draft.
  if (!isAdminEmail(m.body.from, g.env))
    return json({ error: "Sending is on for test replies to your own addresses only, for now. Nothing sent." }, 403);
  const text = typeof raw === "string" ? unmark(raw).trim() : "";
  if (!text || text.length > 20_000) return json({ error: "Write the reply first." }, 400);

  let held = m.draft?.gmail;
  try {
    if (held) {
      const { record } = await lockOp(g.env, "sendState", held.id);
      if (record?.state === "sending") return json({ status: "unknown", error: "Still sending. Nothing is sent twice: check again in a minute." }, 202);
      if (record?.state === "sent") return done(g, m, text, record.sentId);
    }
    const mail = { to: m.body.from, subject: m.body.subject || "Your note", text, replyTo: m.thread ? m.id : undefined };
    const saved = await saveGmailDraft(g.env.GCAL_OAUTH, mail, held?.id).catch((e: unknown) => {
      // The held draft was discarded in Gmail: make a new one.
      if (held && statusOf(e) === 404) return saveGmailDraft(g.env.GCAL_OAUTH, mail);
      throw e;
    });
    held = { id: saved.id, messageId: saved.messageId };
    const kept: HeldDraft = { ...(m.draft ?? { text, learned: [], template: true }), gmail: held };
    await saveDraft(g.desk.db, g.s, m.id, kept);
  } catch (e) {
    return upstreamError("desk: gmail draft", e, errorText(e));
  }

  let result;
  try {
    result = await lockOp(g.env, "sendDraft", held);
  } catch (e) {
    console.error("desk: send lock", String(e));
    return json({ status: "unknown", error: "No answer yet. Nothing is sent twice: check again in a minute." }, 503);
  }
  if (result.status !== "sent") return json(result, result.status === "unknown" ? 202 : 409);
  await done(g, m, text, result.record.sentId);
  return json(result);
}

/** After a send: the email is replied, and the pair is learned from (best effort; the sync skips a pair it already has). */
async function done(g: Gate, m: OpenMail, text: string, sentId?: string) {
  await setState(g.desk.db, m.id, "replied");
  if (sentId) {
    const vec = await embed(g.desk, m.body.text || m.body.subject).catch(logged("desk: embed"));
    if (vec)
      await addExample(
        g.desk.db,
        g.s,
        { id: sentId, person: m.person, source: "sent", category: m.category, at: Date.now() },
        { incoming: m.body.text, reply: text, subject: m.body.subject },
        vec,
      ).catch(logged("desk: learn"));
  }
  return json({ status: "sent", again: true });
}
