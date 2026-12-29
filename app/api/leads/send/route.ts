import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseHuman } from "@/lib/admin/vouch";
import { lockOp } from "@/lib/lock/client";
import { bodyOf, json } from "@/lib/http";
import { logged } from "@/lib/utils";
import { recordLead } from "@/lib/leads/lead-store";
import { readDraft, readSent } from "@/lib/leads/mail/drafts";

/* ── POST /api/leads/send: Julian's Send, one email per draft ─────
 * `{ id, messageId }`: the Gmail draft and the message the desk showed him.
 * Only Julian's Cloudflare Access sign-in (hello@ or ADMIN_EMAILS) may send, and a cookie-only
 * request only from this site's own page (`ownWrite`), so a cross-site form
 * cannot ride his cookie. QA's service token is refused here too, so "Claude
 * sessions make drafts, only his tap sends" holds in the server, not by habit. The send itself runs inside the booking lock
 * (`lib/leads/mail/send.ts`): a second tap, a second device or a retry gets
 * the first one's answer, a lost answer is settled by asking Gmail, never by
 * sending again, and a draft changed or sent in Gmail since sends nothing.
 * Nothing retries here: "unknown" means ask again in a minute (GET
 * /api/leads/draft?id=). After a send the tracked email is marked sent at
 * once, and a mail that carries a quote or an invoice is put on its lead here (sent, and the stage it moves to), so a closed
 * tab loses nothing; the Gmail sync reads the same message later and adds nothing. `lead` in the answer is that lead. The bounce look runs when the desk reads it (`app/api/leads/track`).
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const no = await refuseHuman(request, env, "Only Julian's own sign-in can send. Open the desk at juliangigola.com/admin.");
  if (no) return no;
  const b = await bodyOf(request);
  const id = typeof b?.id === "string" && b.id.length <= 64 ? b.id : "";
  const messageId = typeof b?.messageId === "string" && b.messageId.length <= 64 ? b.messageId : "";
  // The message he saw is required: a draft edited in Gmail since must not go out unseen.
  if (!id || !messageId) return json({ error: "Which draft, and which version of it?" }, 400);

  // The quote or invoice on it, as the desk names it: one paper goes out once, whichever draft it is on.
  const paper = typeof b?.paper === "string" && b.paper.length <= 160 ? b.paper : undefined;

  // Read before the lock so a sent copy can be marked sent; the lock re-reads it before sending.
  const draft = await readDraft(env.GCAL_OAUTH, id).catch(logged("send: draft read"));
  let result;
  try {
    result = await lockOp(env, "sendDraft", { id, messageId, paper });
  } catch (e) {
    console.error("send: lock", String(e));
    return json({ status: "unknown", error: "No answer yet. Nothing is sent twice: check again in a minute." }, 503);
  }
  if (result.status === "sent" && !result.again && draft?.track && result.record.sentId)
    await lockOp(env, "mailSent", {
      track: draft.track,
      threadId: result.record.threadId,
      to: [draft.to.toLowerCase()],
      at: result.record.at,
      id: result.record.sentId,
    }).catch(logged("send: mark tracked"));
  // Named as the sync names it: "Quote Q1226", "Invoice 1226". An answer to a retry too, whose draft is gone by now.
  const sentId = result.status === "sent" ? result.record.sentId : undefined;
  const mail = sentId ? (draft ?? (await readSent(env.GCAL_OAUTH, sentId).catch(logged("send: sent read")))) : undefined;
  const to = mail && /[^\s<>,;]+@[^\s<>,;]+/.exec(mail.to)?.[0];
  const lead =
    result.status === "sent" && mail && to && /\b(quote|invoice) Q?\d/i.test(mail.subject)
      ? await recordLead(
          env,
          to,
          { event: { at: result.record.at, kind: "replied", ref: sentId, note: mail.subject.slice(0, 120) }, mailed: mail.subject },
          { known: true },
        ).catch(logged("send: lead"))
      : undefined;
  if (lead?.status === "written") return json({ ...result, lead: { ...lead.lead, id: lead.id } });
  return json(result, result.status === "sent" ? 200 : result.status === "unknown" ? 202 : 409);
}
