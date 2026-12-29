import { googleApi } from "@/lib/google";
import { statusOf } from "@/lib/http";
import type { Store } from "@/lib/lock/store";
import { GMAIL } from "./build";
import { readDraft, type GmailMessage } from "./drafts";

/* ── one send per draft, never two ───────────────────────────────
 * Julian's rule: no email is ever sent twice. This runs inside the booking
 * lock (`worker/booking-lock.ts`, one op at a time), so a second tap, a
 * second tab or a retried request waits for the first to finish and then
 * reads its record. The key is the Gmail draft id, `send:<draftId>`, written
 * as "sending" before Gmail is called and "sent" after. A send whose answer
 * was lost is settled by asking Gmail (is the draft still there, is it in
 * Sent), never by sending again. Only Julian's tap in the app reaches this:
 * no route sends in phase 1, and Claude sessions never call it.
 * ─────────────────────────────────────────────────────────────── */

export type SendRecord = { state: "sending" | "sent"; at: string; messageId: string; threadId: string; sentId?: string };
export type SendResult =
  /** It went: now, or by an earlier request (`again`). */
  | { status: "sent"; record: SendRecord; again?: boolean }
  /** Not in Gmail drafts: sent from Gmail, or discarded. Nothing sent. */
  | { status: "gone" }
  /** Changed in Gmail since the app read it: send it there. Nothing sent. */
  | { status: "edited" }
  /** It did not go; the draft is still there to try again. */
  | { status: "not-sent"; error?: string }
  /** Gmail's answer was lost a moment ago: not known yet, never resent. Ask again in a minute. */
  | { status: "unknown"; error?: string };

/** Which draft a paper (a quote, an invoice) was sent by. */
const paperKey = (paper: string) => `send-paper:${paper}`;
export const sendKey = (draftId: string) => `send:${draftId}`;
/** A lost answer younger than this is not settled: right after a send Gmail's draft list can lag (seen in MAIL PROTO). */
export const SETTLE_MS = 2 * 60_000;

/** The send record for a draft, if any (a cleared one is stored as null). */
export const sendRecord = async (store: Store, draftId: string) => (await store.get<SendRecord | null>(sendKey(draftId))) ?? null;

/** The sent copy of a lost send: in its thread, labelled SENT, no older than the send itself. */
async function sentCopy(secret: string | undefined, r: SendRecord): Promise<GmailMessage | undefined> {
  const { messages = [] } = await googleApi<{ messages?: GmailMessage[] }>(
    secret,
    `${GMAIL}/threads/${encodeURIComponent(r.threadId)}?format=minimal`,
  );
  const from = Date.parse(r.at) - 60_000;
  return messages
    .filter(
      (m) => m.labelIds?.includes("SENT") && !m.labelIds.includes("DRAFT") && (m.id === r.messageId || Number(m.internalDate) >= from),
    )
    .at(-1);
}

/** Sends draft `id` once. `messageId`: the version the app showed; a different one in Gmail means it was edited there.
    `paper`: the quote or invoice on it. Two screens can each make a draft of one paper: the second gets the first one's answer. */
export async function sendDraft(
  store: Store,
  secret: string | undefined,
  arg: { id: string; messageId?: string; paper?: string },
  now = Date.now(),
): Promise<SendResult> {
  const first = arg.paper && (await store.get<string>(paperKey(arg.paper)));
  if (first && first !== arg.id && (await sendRecord(store, first))) return sendDraft(store, secret, { id: first }, now);
  const key = sendKey(arg.id);
  const held = await sendRecord(store, arg.id);
  if (held?.state === "sent") return { status: "sent", record: held, again: true };

  if (held?.state === "sending") {
    if (now - Date.parse(held.at) < SETTLE_MS) return { status: "unknown" };
    // The draft is still there: Gmail removes it as it sends, so it never went.
    if (await readDraft(secret, arg.id)) {
      await store.put(key, null);
      return { status: "not-sent" };
    }
    const copy = await sentCopy(secret, held);
    if (copy) {
      const record: SendRecord = { ...held, state: "sent", sentId: copy.id };
      await store.put(key, record);
      return { status: "sent", record, again: true };
    }
    // Gone and not in Sent: discarded. Nothing went.
    await store.put(key, null);
    return { status: "gone" };
  }

  // Read again right before sending: sent from Gmail, discarded, or edited there since the app showed it.
  const draft = await readDraft(secret, arg.id);
  if (!draft) return { status: "gone" };
  if (arg.messageId && draft.messageId !== arg.messageId) return { status: "edited" };

  const sending: SendRecord = { state: "sending", at: new Date(now).toISOString(), messageId: draft.messageId, threadId: draft.threadId };
  await store.put(key, sending);
  if (arg.paper) await store.put(paperKey(arg.paper), arg.id);
  try {
    const sent = await googleApi<GmailMessage>(secret, `${GMAIL}/drafts/send`, { method: "POST", body: { id: arg.id } });
    const record: SendRecord = { ...sending, state: "sent", sentId: sent.id, threadId: sent.threadId || sending.threadId };
    await store.put(key, record);
    return { status: "sent", record };
  } catch (e) {
    const status = statusOf(e);
    // Gmail answered and refused: nothing went. Anything else (a timeout, a 5xx) may have sent: keep "sending" for the settle above.
    if (status && status >= 400 && status < 500) {
      await store.put(key, null);
      return { status: "not-sent", error: String(e) };
    }
    console.error("mail: send answer lost", arg.id, String(e));
    return { status: "unknown", error: String(e) };
  }
}
