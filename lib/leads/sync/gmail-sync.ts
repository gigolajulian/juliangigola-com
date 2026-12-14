import { lockOp } from "@/lib/lock/client";
import { googleApi } from "@/lib/google";
import { realFrom } from "@/lib/email/client-mail";
import { statusOf } from "@/lib/http";
import { sealerFor, type Sealer } from "@/lib/seal";
import { logged } from "@/lib/utils";
import type { InboxKV as KV } from "@/lib/kv";
import { type Change } from "../leads";
import { canonLeads, findLead, recordLead, type LeadStore } from "../lead-store";
import { BODY_FIELDS, ingestMail, replyDesk, type Desk, type FullMsg, type ReplyEnv } from "../reply/ingest";
import { sweep } from "../reply/store";
import { CATEGORY_LABEL, skipMail } from "../reply/sort";
import { openMail, type HeldDraft } from "../reply/desk";
import { draftReply, saveDraft as keepDraft } from "../reply/draft";
import { unmark } from "../reply/rules";
import { saveDraft as saveGmailDraft } from "../mail/drafts";
import { notify } from "../lead-push";
import { isAdminEmail } from "@/lib/admin/access";

/* ── hello@'s Gmail on the lead timeline ─────────────────────────
 * His own Gmail replies show on the lead's timeline. Every ten
 * minutes the booking Worker's cron pings `app/api/leads/gmail`, which reads
 * what changed in hello@'s mailbox since last time (Gmail history, read-only
 * scope on the same `GCAL_OAUTH` token) and folds each mail into the lead it
 * is with: his sent mail as "replied", theirs as "wrote". A first email from
 * a stranger becomes a new lead flagged "unsorted" (Julian, 2026-12-10), unless
 * it is bulk or automated (`newLead`); the rest of his mail is never stored.
 * Trashing such a lead keeps their next mail in the trash, and once it is
 * deleted for good its `gone:` tombstone keeps them out. The cursor is the
 * one plain value kept, a Gmail history id.
 * Tracked email (`lib/leads/mail/track.ts`): a sent copy marks its track
 * sent, and a mailer-daemon reply pointing back at it marks it bounced, with
 * Gmail's reason. Bounces come from outside the lead list: the one kind of
 * mail read that isn't a lead's, and only its headers and snippet.
 * The reply desk (`lib/leads/reply/ingest.ts`), when REPLY_DESK is on, also
 * reads bodies and keeps hello@'s mail sorted and sealed in D1; off, nothing
 * here changes.
 * ─────────────────────────────────────────────────────────────── */

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
export const CURSOR = "gmail:history";
/** Messages read per run, and the run's wall-clock budget. Workers Paid allows 10,000 subrequests a run and each
    message costs about 15 (Gmail, KV, the lock, the reply desk), so 200 is far under; 20 s stays far under the
    ten-minute cron, so two runs never read from one cursor. A backlog past either resumes from the cursor next run. */
const BUDGET = 200;
const BUDGET_MS = 20_000;
const SKIP = ["SPAM", "TRASH", "DRAFT", "CHAT"];
/** Headers and attachment names, no bodies: `format=metadata` has no part names, so the full format cut down by `fields`. */
export const FIELDS =
  "format=full&fields=id,threadId,labelIds,internalDate,snippet,payload(headers(name,value),parts(filename,parts(filename,parts(filename))))";

type Part = { filename?: string; parts?: Part[] };
export type Msg = {
  id: string;
  threadId?: string;
  snippet?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: { headers?: { name: string; value: string }[]; parts?: Part[] };
};
/** Attachment names, nested parts included: an invoice PDF is named "INVOICE 1126 - CLIENT.pdf". */
const files = (ps: Part[] = []): string[] => ps.flatMap((p) => [...(p.filename ? [p.filename] : []), ...files(p.parts)]);
type History = { history?: { id: string; messagesAdded?: { message: Msg }[] }[]; historyId?: string; nextPageToken?: string };

const ADDRESS = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g;
/** Addresses in a header, lowercased, minus his own domain (hello@, book@, the site's notifications). */
const people = (h: string) => [...h.matchAll(ADDRESS)].map((m) => m[0].toLowerCase()).filter((a) => !a.endsWith("@juliangigola.com"));

/** What one Gmail message means for leads: who it was with, and the event. */
export function mailChanges(m: Msg): { email: string; c: Change }[] {
  const labels = m.labelIds ?? [];
  if (labels.some((l) => SKIP.includes(l))) return [];
  const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? "";
  // no internalDate would make an Invalid Date and throw outside the per-lead guard, stalling the cursor
  const event = {
    at: new Date(Number(m.internalDate) || Date.now()).toISOString(),
    ref: m.id,
    note: h("subject").slice(0, 120) || undefined,
  };
  if (labels.includes("SENT")) {
    const mailed = [h("subject"), ...files(m.payload?.parts)].join(" | ");
    return people(`${h("to")},${h("cc")}`).map((email) => ({
      email,
      c: { event: { ...event, kind: "replied" as const }, ...(/invoice/i.test(mailed) ? { mailed } : {}) },
    }));
  }
  const from = realFrom(h);
  const [email] = people(from);
  const name = from
    .replace(/<[^>]*>/, "")
    .replace(/"/g, "")
    .trim();
  return email ? [{ email, c: { event: { ...event, kind: "wrote" as const }, ...(name && !name.includes("@") ? { name } : {}) } }] : [];
}

const BOUNCER = /mailer-daemon|postmaster/i;

/** What one Gmail message means for tracked email: a sent copy, a bounce, or nothing. */
export function trackChange(m: Msg) {
  const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? "";
  const at = new Date(Number(m.internalDate) || Date.now()).toISOString();
  if (m.labelIds?.includes("SENT")) {
    const to = [...`${h("to")},${h("cc")}`.matchAll(ADDRESS)].map((x) => x[0].toLowerCase());
    return {
      sent: { track: h("x-jg-track") || undefined, threadId: m.threadId, to, at, id: m.id, messageId: h("message-id") || undefined },
    };
  }
  if (!BOUNCER.test(h("from"))) return null;
  const refs = `${h("in-reply-to")} ${h("references")}`.split(/\s+/).filter((r) => r.startsWith("<"));
  return refs.length ? { bounce: { refs, at, reason: (m.snippet ?? "").slice(0, 300) } } : null;
}

type SyncEnv = LeadStore & Parameters<typeof lockOp>[0] & ReplyEnv & { GCAL_OAUTH?: string; ADMIN_EMAILS?: string };

/** Gmail's bulk tabs and a message filed past the inbox: never a person asking about a shoot. */
const NOT_A_PERSON = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_FORUMS"];
const OWN = /[@.]juliangigola\.com$/i;

/** Whether a stranger's mail may start a lead: inbound, in the inbox, not bulk or automated, not his own
    (any juliangigola.com address, the site's alerts included, or ADMIN_EMAILS), and not someone deleted for good. */
async function newLead(env: SyncEnv, kv: KV, s: Sealer, m: Msg, email: string, c: Change): Promise<boolean> {
  const labels = m.labelIds ?? [];
  if (c.event.kind !== "wrote" || !labels.includes("INBOX") || labels.some((l) => NOT_A_PERSON.includes(l))) return false;
  const headers = m.payload?.headers ?? [];
  if (skipMail(headers) || BOUNCER.test(email) || OWN.test(email) || isAdminEmail(email, env)) return false;
  return !(await isGone(kv, s, email));
}

/** Whether someone was deleted for good. Every key generation, as `importNotion` checks: `s.id` alone misses a tombstone from before a key change. */
const isGone = async (kv: KV, s: Sealer, email: string) =>
  (await Promise.all((await s.ids(email)).map((i) => kv.get(`gone:${i}`)))).some((v: unknown) => v !== null);

/** Hands one message to the reply desk, unless a sender deleted for good wrote it: they stay out of the desk and
    the Contacts list too. Never throws: the desk failing must not stall the cursor or the leads. */
async function noteDesk(d: Desk | null, s: Sealer, kv: KV, m: Msg) {
  if (!d) return;
  try {
    const [from] = m.labelIds?.includes("SENT") ? [] : mailChanges(m);
    if (from && (await isGone(kv, s, from.email))) return;
    await ingestMail(d, s, m as FullMsg, async (email) => !!(await findLead(kv, s, email)).lead);
  } catch (e) {
    logged("reply desk")(e);
  }
}

/** A stranger's first email: with the reply desk on, a reply is drafted into hello@'s Gmail in their thread (never
    sent) and kept on the desk, so his Send reuses it. Then one ping, "Draft ready" or "New inquiry" (Julian,
    2026-12-14: one ping). Never throws: a failed draft still pings, and must not stall the cursor. */
async function draftFirst(env: SyncEnv, kv: KV, d: Desk | null, s: Sealer, m: Msg, name: string) {
  let title = "New inquiry";
  let what = "";
  try {
    const row = d && (await openMail(d.db, s, m.id));
    if (d && row) {
      what = CATEGORY_LABEL[row.category];
      const draft = row.state === "new" && !row.draft ? await draftReply(d, s, row.body, row.category) : null;
      if (draft) {
        const mail = { to: row.body.from, subject: row.body.subject || "Your note", text: unmark(draft.text), replyTo: m.id };
        const g = await saveGmailDraft(env.GCAL_OAUTH, mail);
        const held: HeldDraft = { ...draft, gmail: { id: g.id, messageId: g.messageId } };
        await keepDraft(d.db, s, m.id, held);
        title = "Draft ready";
      }
    }
  } catch (e) {
    console.error("gmail sync draft", String(e));
  }
  await notify(kv, env.VAPID_KEY, { title, body: [name, what].filter(Boolean).join(", "), url: "/admin/leads" });
}

/** Hands a sent copy or a bounce to the tracker. Never throws: the lock failing must not stall the cursor. */
async function noteTracked(env: SyncEnv, m: Msg) {
  const t = trackChange(m);
  try {
    if (t?.sent) await lockOp(env, "mailSent", t.sent);
    else if (t?.bounce) await lockOp(env, "mailBounce", t.bounce);
  } catch (e) {
    console.error("gmail sync tracking", String(e));
  }
}

/** Reads what is new in hello@'s mailbox and folds it into leads. Returns how many lead events it handed over (a repeat folds in as a no-op). */
export async function syncGmail(env: SyncEnv): Promise<number> {
  const kv = env.INBOX;
  const s = await sealerFor(env);
  if (!kv || !s) return 0;
  await canonLeads(kv, s);
  const restart = async () => {
    const { historyId } = await googleApi<{ historyId: string }>(env.GCAL_OAUTH, `${GMAIL}/profile`);
    await kv.put(CURSOR, historyId);
    return 0;
  };
  const start = await kv.get(CURSOR);
  // First run, nothing to read from: start from now. Mail before the sync is not backfilled.
  if (!start) return restart();
  const desk = replyDesk(env);
  if (desk) await sweep(desk.db).catch(logged("reply sweep"));
  const fields = desk ? BODY_FIELDS : FIELDS;

  let folded = 0;
  let read = 0;
  let cursor = start;
  let page: string | undefined;
  const until = Date.now() + BUDGET_MS;
  // A failure mid-run keeps what was read: the cursor moves past the finished records, then the error goes on up.
  try {
    do {
      let h: History;
      try {
        h = await googleApi<History>(
          env.GCAL_OAUTH,
          `${GMAIL}/history?startHistoryId=${start}&historyTypes=messageAdded${page ? `&pageToken=${page}` : ""}`,
        );
      } catch (e) {
        // A cursor older than Gmail keeps (about a week): start again from now.
        if (statusOf(e) === 404) return restart();
        throw e;
      }
      for (const r of h.history ?? []) {
        const added = (r.messagesAdded ?? []).map((a) => a.message).filter((m) => !m.labelIds?.some((l) => SKIP.includes(l)));
        if (read > 0 && (read + added.length > BUDGET || Date.now() > until)) {
          await kv.put(CURSOR, cursor);
          return folded;
        }
        for (const { id } of added) {
          read++;
          let m: Msg;
          try {
            m = await googleApi<Msg>(env.GCAL_OAUTH, `${GMAIL}/messages/${id}?${fields}`);
          } catch (e) {
            // Deleted (or a draft replaced) since history listed it: skip it, or the cursor never moves past it.
            if (statusOf(e) === 404) continue;
            throw e;
          }
          await noteTracked(env, m);
          await noteDesk(desk, s, kv, m);
          for (const { email, c } of mailChanges(m)) {
            // One lead that will not open must not stop the sync: the cursor would never move past it.
            try {
              // People on the desk, as a lead or one of its people; a stranger only through `newLead`: a newsletter is not a lead.
              const known = !!(await findLead(kv, s, email)).lead;
              if (!known && !(await newLead(env, kv, s, m, email, c))) continue;
              const change: Change = known ? c : { ...c, source: "Email", flag: "unsorted", snippet: m.snippet ?? "" };
              // A stranger's first email pings once, from `draftFirst`, not as "New reply".
              const r = await recordLead(known ? env : { ...env, VAPID_KEY: undefined }, email, change);
              if (r.status !== "written") continue;
              folded++;
              if (!known) await draftFirst(env, kv, desk, s, m, r.lead.name || email);
            } catch (e) {
              console.error("gmail sync lead", String(e));
            }
          }
        }
        cursor = r.id;
      }
      page = h.nextPageToken;
      if (!page && h.historyId) cursor = h.historyId;
    } while (page);
  } catch (e) {
    if (cursor !== start) await kv.put(CURSOR, cursor).catch(logged("gmail cursor"));
    throw e;
  }
  await kv.put(CURSOR, cursor);
  return folded;
}
