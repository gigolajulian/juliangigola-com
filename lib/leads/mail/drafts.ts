import { googleApi } from "@/lib/google";
import { statusOf } from "@/lib/http";
import { GMAIL, mime, raw, signature, type Mail, type Thread } from "./build";
import { keptPdf } from "./pdf";

/* ── hello@'s Gmail drafts, for the lead desk ────────────────────
 * Make, update, read, list and discard real Gmail drafts on hello@ through
 * the API (scope gmail.compose on `GCAL_OAUTH`). The draft id never changes
 * on an update, and it is the key a send is held by (`./send.ts`), so a draft
 * is never deleted and made again. Nothing here sends.
 * ─────────────────────────────────────────────────────────────── */

type Header = { name: string; value: string };
export type GmailMessage = {
  id: string;
  threadId: string;
  labelIds?: string[];
  internalDate?: string;
  snippet?: string;
  payload?: { headers?: Header[] };
};
type GmailDraft = { id: string; message: GmailMessage };

export const header = (m: GmailMessage | undefined, name: string) =>
  m?.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

/** What the desk shows for a draft: who, what, which thread, and the message id a send checks against. */
export type Draft = {
  id: string;
  messageId: string;
  threadId: string;
  to: string;
  subject: string;
  snippet: string;
  at?: string;
  track?: string;
};
const view = (d: GmailDraft): Draft => ({
  id: d.id,
  messageId: d.message.id,
  threadId: d.message.threadId,
  to: header(d.message, "to"),
  subject: header(d.message, "subject"),
  snippet: d.message.snippet ?? "",
  at: d.message.internalDate ? new Date(Number(d.message.internalDate)).toISOString() : undefined,
  track: header(d.message, "x-jg-track") || undefined,
});

const META = "format=metadata&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=X-JG-Track";

/** Google's answer when the token lacks gmail.compose: hello@ has to sign in once more with `scripts/gsc-auth.mjs ... cal`. */
export const needsReauth = (e: unknown) => statusOf(e) === 403 && /insufficient|scope|permission/i.test(String(e));

/** The thread a reply joins: the message it answers, its Message-ID and References. */
export async function threadOf(secret: string | undefined, messageId: string): Promise<Thread> {
  const m = await googleApi<GmailMessage>(
    secret,
    `${GMAIL}/messages/${encodeURIComponent(messageId)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=Subject`,
  );
  const id = header(m, "message-id");
  if (!id) throw new Error("That message has no Message-ID to reply to.");
  return { threadId: m.threadId, messageId: id, references: header(m, "references") || undefined, subject: header(m, "subject") };
}

/** Makes the draft, or updates `draftId` in place: with no `file` given it keeps the PDF that is on it. A reply goes into the thread it answers. */
export async function saveDraft(
  secret: string | undefined,
  mail: Omit<Mail, "reply"> & { replyTo?: string },
  draftId?: string,
): Promise<Draft> {
  const reply = mail.replyTo ? await threadOf(secret, mail.replyTo) : undefined;
  const file = mail.file ?? (draftId ? await keptPdf(secret, draftId) : undefined);
  const message = { raw: raw(mime({ ...mail, file, reply }, await signature(secret))), ...(reply && { threadId: reply.threadId }) };
  const d = draftId
    ? await googleApi<GmailDraft>(secret, `${GMAIL}/drafts/${encodeURIComponent(draftId)}`, {
        method: "PUT",
        body: { id: draftId, message },
      })
    : await googleApi<GmailDraft>(secret, `${GMAIL}/drafts`, { method: "POST", body: { message } });
  const saved = await readDraft(secret, d.id);
  if (!saved) throw new Error("Gmail did not return the saved draft");
  return saved;
}

/** One draft, or null when Gmail has no such draft (sent from Gmail, or discarded). */
export async function readDraft(secret: string | undefined, id: string): Promise<Draft | null> {
  try {
    return view(await googleApi<GmailDraft>(secret, `${GMAIL}/drafts/${encodeURIComponent(id)}?${META}`));
  } catch (e) {
    if (statusOf(e) === 404) return null;
    throw e;
  }
}

/** Who a sent message went to and its subject: its draft is gone once it is sent. */
export async function readSent(secret: string | undefined, id: string): Promise<{ to: string; subject: string }> {
  const m = await googleApi<GmailMessage>(secret, `${GMAIL}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=To&metadataHeaders=Subject`);
  return { to: header(m, "to"), subject: header(m, "subject") };
}

/** Every draft on hello@, newest first, for the drafts tracker. shortcut: one page of 40 (a read each, under the subrequest cap), more waits for a cursor. */
export async function listDrafts(secret: string | undefined): Promise<Draft[]> {
  const { drafts = [] } = await googleApi<{ drafts?: { id: string }[] }>(secret, `${GMAIL}/drafts?maxResults=40`);
  const all = await Promise.all(drafts.map((d) => readDraft(secret, d.id)));
  return all.filter((d): d is Draft => !!d);
}

/** Discards the draft. A draft already gone is fine. */
export async function discardDraft(secret: string | undefined, id: string): Promise<void> {
  try {
    await googleApi(secret, `${GMAIL}/drafts/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch (e) {
    if (statusOf(e) !== 404) throw e;
  }
}
