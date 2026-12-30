import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseHuman } from "@/lib/admin/vouch";
import { lockOp } from "@/lib/lock/client";
import { bodyOf, json } from "@/lib/http";
import { logged } from "@/lib/utils";
import { findLead, recordLead } from "@/lib/leads/lead-store";
import { readDraft, readSent, type Draft } from "@/lib/leads/mail/drafts";
import { draftPdf, sentPdf } from "@/lib/leads/mail/pdf";
import { mayGo, outdated, paperBy, paperId, paperName, paperOnDraft } from "@/lib/leads/paper";
import { isQuote } from "@/lib/leads/invoice";
import { sealerFor } from "@/lib/seal";

/* ── POST /api/leads/send: Julian's Send, one email per draft ─────
 * `{ id, messageId, no?, paper? }`: the Gmail draft and the message the desk showed him, and the number of the quote or invoice
 * on it with its key for the lock (`paperId`). A paper is checked against the lead the draft is addressed to before it goes: it
 * is there, may still go (`lib/leads/paper.ts`) and its PDF is on the mail. A draft made for a paper is known as one from any
 * other part of the desk too.
 * Only Julian's Cloudflare Access sign-in (hello@ or ADMIN_EMAILS) may send, and a cookie-only
 * request only from this site's own page (`ownWrite`), so a cross-site form
 * cannot ride his cookie. QA's service token is refused here too, so "Claude
 * sessions make drafts, only his tap sends" holds in the server, not by habit. The send itself runs inside the booking lock
 * (`lib/leads/mail/send.ts`): a second tap, a second device or a retry gets
 * the first one's answer, a lost answer is settled by asking Gmail, never by
 * sending again, and a draft changed or sent in Gmail since sends nothing.
 * Nothing retries here: "unknown" means ask again in a minute (GET
 * /api/leads/draft?id=). After a send the tracked email is marked sent at
 * once, and a paper is marked sent on its lead here by its number (and the stage it moves to), so a closed
 * tab loses nothing; the Gmail sync reads the same message later and adds nothing. Words mark one only for a tab from before
 * 2026-12-30, which sends no number, and only with a PDF on the mail. `lead` in the answer is that lead. The bounce look runs when the desk reads it (`app/api/leads/track`).
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const ADDRESS = /[^\s<>,;]+@[^\s<>,;]+/;

/** The lead an address belongs to, or null. */
async function leadAt(env: CloudflareEnv, to: string) {
  const s = await sealerFor(env);
  const email = ADDRESS.exec(to)?.[0];
  return s && env.INBOX && email ? findLead(env.INBOX, s, email) : null;
}

/** Why a paper's mail stays. "stopped": there is nothing left to send, and `lead` shows it. */
type Why = { status: "not-sent" | "stopped"; error: string; lead?: unknown };

/** The paper on a draft, named by the desk (`no`) or by the draft itself, with its key for the lock, and why it may not go.
    Neither for an ordinary mail. Throws when it cannot be checked. */
async function paperOn(env: CloudflareEnv, draft: Draft, no: string, key?: string, edited?: string): Promise<{ no?: string; key?: string; why?: Why }> {
  const at = await leadAt(env, draft.to).catch((e: unknown) => {
    if (no) throw e;
    logged("send: lead read")(e);
    return null;
  });
  const doc = at?.lead && (no ? paperBy(at.lead, no) : paperOnDraft(at.lead, draft.id));
  const own = at && doc ? paperId(at.id, doc) : undefined;
  if (!at?.lead || !doc || (no && key && key !== own))
    return no ? { why: { status: "not-sent", error: `${paperName({ no })} is not on the lead this mail goes to. Nothing was sent. If you just made it, send again.` } } : {};
  const found = { no: doc.no, key: own };
  const may = mayGo(at.lead, isQuote(doc) ? "quote" : "invoice", doc.no);
  if ("say" in may) return { ...found, why: { status: "stopped", error: may.say, lead: { ...at.lead, id: at.id } } };
  // The version whose page he sent. A change saved since, on another screen, is not on this mail.
  if (no && edited !== undefined && edited !== (doc.editedAt ?? ""))
    return { ...found, why: { status: "not-sent", error: `${paperName(doc)} was changed a moment ago, so nothing was sent. Check it, then send again.` } };
  if (!no && outdated(at.lead, draft.id, doc))
    return { ...found, why: { status: "not-sent", error: `${paperName(doc)} changed after this mail was written, so nothing was sent. Send it from the client's page.` } };
  const has = await draftPdf(env.GCAL_OAUTH, draft.id);
  // A version newer than the one he saw is the lock's to refuse.
  if (has.pdf || has.messageId !== draft.messageId) return found;
  return { ...found, why: { status: "not-sent", error: `The PDF of ${paperName(doc).toLowerCase()} is not on this mail, so nothing was sent. Send it from the client's page.` } };
}

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const refused = await refuseHuman(request, env, "Only Julian's own sign-in can send. Open the desk at juliangigola.com/admin.");
  if (refused) return refused;
  const b = await bodyOf(request);
  const id = typeof b?.id === "string" && b.id.length <= 64 ? b.id : "";
  const messageId = typeof b?.messageId === "string" && b.messageId.length <= 64 ? b.messageId : "";
  // The message he saw is required: a draft edited in Gmail since must not go out unseen.
  if (!id || !messageId) return json({ error: "Which draft, and which version of it?" }, 400);

  // The quote or invoice on it. One paper goes out once, whichever draft it is on.
  const no = typeof b?.no === "string" && b.no.length <= 12 ? b.no : "";
  const key = typeof b?.paper === "string" && b.paper.length <= 160 ? b.paper : undefined;

  const edited = typeof b?.edited === "string" && b.edited.length <= 40 ? b.edited : undefined;

  const unknown = (label: string, e: unknown) => {
    console.error(label, String(e));
    return json({ status: "unknown", error: "No answer yet. Nothing is sent twice: check again in a minute." }, 503);
  };
  // Read before the lock so a sent copy can be marked sent; the lock re-reads it before sending.
  let draft: Draft | null = null;
  try {
    draft = await readDraft(env.GCAL_OAUTH, id);
  } catch (e) {
    // For every mail: a paper's own draft is known only once it is read.
    return unknown("send: draft read", e);
  }
  // Only the version he saw can go from here. Any other, or a draft that is gone, only asks the lock what became of it.
  let paper: Awaited<ReturnType<typeof paperOn>> = {};
  if (draft?.messageId === messageId)
    try {
      paper = await paperOn(env, draft, no, key, edited);
    } catch (e) {
      return unknown("send: paper check", e);
    }
  const sends = paper.no ?? no;

  let result;
  try {
    // A send of this draft that is under way or done is the lock's to answer, also for a paper that may not go: asked with no
    // version that can match, so this never sends.
    result = await lockOp(env, "sendDraft", paper.why ? { id, messageId: "none" } : { id, messageId, paper: paper.key ?? key });
  } catch (e) {
    return unknown("send: lock", e);
  }
  if (paper.why && result.status !== "sent" && result.status !== "unknown") return json(paper.why, 409);
  if (result.status === "sent" && !result.again && draft?.track && result.record.sentId)
    await lockOp(env, "mailSent", {
      track: draft.track,
      threadId: result.record.threadId,
      to: [draft.to.toLowerCase()],
      at: result.record.at,
      id: result.record.sentId,
    }).catch(logged("send: mark tracked"));
  // An answer to a retry too, whose draft is gone by now.
  const sentId = result.status === "sent" ? result.record.sentId : undefined;
  const mail = sentId ? (draft ?? (await readSent(env.GCAL_OAUTH, sentId).catch(logged("send: sent read")))) : undefined;
  const to = mail && ADDRESS.exec(mail.to)?.[0];
  const words = !!mail && !sends && /\b(quote|invoice) Q?\d/i.test(mail.subject);
  // Named with no PDF on it is an ordinary mail: said on the line, so the sync's words do not mark the paper either.
  const bare = words && (await sentPdf(env.GCAL_OAUTH, sentId!).catch(logged("send: sent pdf"))) === false;
  const lead =
    result.status === "sent" && mail && to && (sends || words)
      ? await recordLead(
          env,
          to,
          {
            event: { at: result.record.at, kind: "replied", ref: sentId, note: mail.subject.slice(0, 120), ...(sends || bare ? { paper: sends } : {}) },
            ...(words && !bare ? { mailed: mail.subject } : {}),
          },
          { known: true },
        ).catch(logged("send: lead"))
      : undefined;
  if (lead?.status === "written") return json({ ...result, lead: { ...lead.lead, id: lead.id } });
  return json(result, result.status === "sent" ? 200 : result.status === "unknown" ? 202 : 409);
}
