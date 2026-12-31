/* ── the reply desk's inbox: hello@'s mail sorted and kept ────────
 * Off unless the Worker var REPLY_DESK is "1" (and MAIL_DB and AI are bound):
 * unset, nothing here reads a body, calls a model or writes a row.
 * - Mail in: bulk mail is skipped (`skipMail`), the rest is sorted and stored
 *   sealed (`store.ts`). A vendor pitch is stored as not a lead.
 * - His reply out: the mail it answers (same Gmail thread) moves to replied,
 *   and the pair becomes an example the drafts learn from (step 3).
 * - Contacts: each human sender also becomes a contact with a role (`noteContact`).
 * - Backfill: his sent replies from the last 3 years, a few per run, under the cap.
 * - Tone: his older iCloud replies, imported once, as examples with no incoming side.
 * A model failure or the daily cap never drops mail: it is stored as "other".
 * Nothing here logs a subject, a body or an address (PRIV-2).
 * ─────────────────────────────────────────────────────────────── */
import type { Seal } from "@/lib/seal";
import { realFrom } from "@/lib/email/client-mail";
import { fromB64url, logged } from "@/lib/utils";
import { keywordRole, linksFrom, parseRole, rolePrompt, type Role } from "./contacts";
import { noteSent, upsertContact } from "./contacts-store";
import { openMail } from "./desk";
import { automatedSender, parseCategory, skipMail, sortPrompt, type Category } from "./sort";
import { addExample, addMail, canSpend, setState, spend, type MailDb } from "./store";

/** The sorter: small and free. One category word back. */
export const SORT_MODEL = "@cf/meta/llama-3.2-3b-instruct";
/** The embedder for examples: multilingual, 1024 numbers. */
export const EMBED_MODEL = "@cf/baai/bge-m3";
/** Neurons per call, rounded well up from the models' per-token prices for a 3,000-character email. */
export const SORT_COST = 10;
export const EMBED_COST = 5;
/** The role call is one word and a city back: the same price as a sort. */
export const ROLE_COST = 10;
/** How much of a text is embedded: the start carries what the email is about. */
const EMBED_CHARS = 2000;

type AiLike = { run(model: string, input: unknown): Promise<unknown> };
export type ReplyEnv = { REPLY_DESK?: string; MAIL_DB?: MailDb; AI?: AiLike };
/** The desk's handles when it is on, null when it is off. */
export const replyDesk = (env: ReplyEnv) => (env.REPLY_DESK === "1" && env.MAIL_DB && env.AI ? { db: env.MAIL_DB, ai: env.AI } : null);
export type Desk = NonNullable<ReturnType<typeof replyDesk>>;

/* ── Gmail bodies ── */

export type Part = { mimeType?: string; filename?: string; body?: { data?: string }; parts?: Part[] };
type Headers = { name: string; value: string }[];
export type FullMsg = { id: string; threadId?: string; labelIds?: string[]; internalDate?: string; payload?: Part & { headers?: Headers } };

/** Gmail's fields for a message with its text parts, three levels down (alternative inside mixed inside related). */
const MSG = "id,threadId,labelIds,internalDate,snippet,payload(mimeType,body/data,headers(name,value),filename,parts(mimeType,filename,body/data,parts(mimeType,filename,body/data,parts(mimeType,filename,body/data))))";
export const BODY_FIELDS = `format=full&fields=${MSG}`;
/** The same for every message of a thread. */
const THREAD_FIELDS = `format=full&fields=messages(${MSG})`;

const dec = new TextDecoder();
const find = (p: Part | undefined, type: string): string | undefined =>
  p?.mimeType === type && p.body?.data ? p.body.data : p?.parts?.map((c) => find(c, type)).find(Boolean);

/** HTML as plain lines: tags out, breaks kept, the common entities opened. */
const plain = (html: string) =>
  html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

/** Where the quoted thread starts in a reply: "On ... wrote:", or Outlook's "From:" block. */
const QUOTE_START = /^(On .{0,200}wrote:|-{2,}\s*Original Message|From: .+)$/im;

/** The new words of a message: its text part (else its HTML, as text), the quoted thread and ">" lines cut, 8,000 characters at most. */
export function mailText(p?: Part): string {
  const raw = find(p, "text/plain") ?? find(p, "text/html");
  if (!raw) return "";
  let t = dec.decode(fromB64url(raw));
  if (!find(p, "text/plain")) t = plain(t);
  t = t.replace(/\r\n/g, "\n");
  const q = QUOTE_START.exec(t);
  if (q) t = t.slice(0, q.index);
  return t
    .split("\n")
    .filter((l) => !l.startsWith(">"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 8000);
}

const header = (m: FullMsg, n: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? "";
/** Its From line, the client behind it when the book@ Group rewrote it. */
const fromOf = (m: FullMsg) => realFrom((n) => header(m, n));
const ADDRESS = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;
/** The sender's address, lowercased. */
export const senderOf = (from: string) => ADDRESS.exec(from)?.[0].toLowerCase() ?? "";
const nameOf = (from: string) => from.replace(/<[^>]*>/, "").replace(/"/g, "").trim();
/** His own domain and its subdomains (the site's booking notices come from notifications.juliangigola.com). */
const OWN = /[@.]juliangigola\.com$/i;

/* ── the models, metered ── */

/** One category, or "other" past the cap or on any model failure. */
export async function sortMail(d: Desk, mail: { from: string; subject: string; text: string }, known: boolean, now = Date.now()): Promise<Category> {
  if (!(await canSpend(d.db, SORT_COST, now))) return "other";
  const r = (await d.ai.run(SORT_MODEL, { messages: sortPrompt(mail, known), max_tokens: 4 }).catch(logged("reply sort"))) as { response?: string } | undefined;
  await spend(d.db, SORT_COST, now);
  const c = parseCategory(r?.response ?? "");
  return c === "client" && !known ? "other" : c;
}

/** His reply can be learned only once, when the sync sees it: its embed may use this much of the room Workers AI leaves above NEURON_CAP. */
export const LEARN_ROOM = 500;

/** The text's embedding, or null past the cap (plus `room`) or on a model failure. */
export async function embed(d: Desk, text: string, now = Date.now(), room = 0): Promise<number[] | null> {
  if (!text.trim() || !(await canSpend(d.db, EMBED_COST - room, now))) return null;
  const r = (await d.ai.run(EMBED_MODEL, { text: [text.slice(0, EMBED_CHARS)] }).catch(logged("reply embed"))) as { data?: number[][] } | undefined;
  await spend(d.db, EMBED_COST, now);
  return r?.data?.[0] ?? null;
}

const has = async (d: Desk, table: "mail" | "examples", id: string) =>
  !!(await d.db.prepare(`SELECT 1 AS x FROM ${table} WHERE id = ?`).bind(id).first<{ x: number }>());

/* ── the sync's hook ── */

/**
 * One message from the Gmail sync. Mail in is sorted and stored; his reply turns the mail it answers into an example.
 * `isClient` says whether an address is already a lead. Throws only on a D1 failure; the sync catches it.
 */
export async function ingestMail(d: Desk, s: Seal & { id(email: string): Promise<string> }, m: FullMsg, isClient: (email: string) => Promise<boolean>) {
  const at = Number(m.internalDate) || Date.now();
  if (m.labelIds?.includes("SENT")) return learnReply(d, s, m, at);
  const hs = m.payload?.headers ?? [];
  if (skipMail(hs) || (await has(d, "mail", m.id))) return;
  const from = senderOf(fromOf(m));
  if (!from || OWN.test(from)) return;
  const body = { from, name: nameOf(fromOf(m)) || undefined, subject: header(m, "subject").slice(0, 300), text: mailText(m.payload) };
  const category = await sortMail(d, body, await isClient(from).catch(() => false));
  const person = await s.id(from);
  await addMail(d.db, s, { id: m.id, thread: m.threadId ?? null, person, category, state: category === "vendor" ? "not_lead" : "new", received: at }, body);
  // The mail is stored: a contact that fails to save must not undo it or stall the sync.
  if (category !== "vendor") await noteContact(d, s, body, person, at).catch(logged("reply contact"));
}

/**
 * Files the sender as a contact. The role comes from the words first, the model only when they say nothing, and
 * only for someone with no role yet: a person who already has one is never asked about again. A model failure or
 * the daily cap files them as "unknown" (asked again on their next mail). The email is data: only a word from the
 * closed list comes back out of it (`parseRole`). `more` is for the backfill, which sees a person's whole history at once.
 * shortcut: someone the model calls "unknown" is asked again on each new mail; a "tried" flag would need a column.
 */
export async function noteContact(
  d: Desk,
  s: Seal,
  m: { from: string; name?: string; subject: string; text: string },
  person: string,
  at: number,
  more: { firstAt?: number; mailCount?: number; inbound?: boolean } = {},
  now = Date.now(),
) {
  const row = await d.db.prepare("SELECT role, role_by FROM contacts WHERE person = ?").bind(person).first<{ role: string; role_by: string }>();
  let role: Role | undefined;
  let city = "";
  if (!row || (row.role === "unknown" && row.role_by === "ai")) {
    role = keywordRole(`${m.subject} ${m.text}`) ?? undefined;
    if (!role && (await canSpend(d.db, ROLE_COST, now))) {
      const r = (await d.ai.run(SORT_MODEL, { messages: rolePrompt(m), max_tokens: 16 }).catch(logged("reply role"))) as { response?: string } | undefined;
      await spend(d.db, ROLE_COST, now);
      ({ role, city } = parseRole(r?.response ?? ""));
    }
  }
  await upsertContact(d.db, s, person, {
    at,
    firstAt: more.firstAt,
    inbound: more.inbound ?? true,
    mailCount: more.mailCount ?? 1,
    role,
    body: { name: m.name?.includes("@") ? "" : m.name, email: m.from, city, what: m.subject.trim().slice(0, 140), links: linksFrom(m.text) },
  });
}

/** His reply: the newest mail in its thread still waiting on him moves to replied, and the pair becomes an example. */
async function learnReply(d: Desk, s: Seal, m: FullMsg, at: number) {
  if (!m.threadId || (await has(d, "examples", m.id))) return;
  const row = await d.db
    .prepare("SELECT id, person, category, sealed FROM mail WHERE thread = ? AND received <= ? AND state IN ('new', 'drafted') ORDER BY received DESC LIMIT 1")
    .bind(m.threadId, at)
    .first<{ id: string; person: string; category: Category; sealed: string }>();
  if (!row) return;
  await setState(d.db, row.id, "replied");
  await noteSent(d.db, row.person, at).catch(logged("reply contact"));
  const reply = mailText(m.payload);
  const incoming = await s.open<{ subject: string; text: string }>(row.sealed);
  const vec = reply && (await embed(d, incoming.text || incoming.subject, Date.now(), LEARN_ROOM));
  if (vec) await addExample(d.db, s, { id: m.id, person: row.person, source: "hello", category: row.category, at }, { incoming: incoming.text, reply, subject: incoming.subject }, vec);
}

/* ── the backfill: his sent replies, 3 years back ── */

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
export const BACKFILL = "backfill";
/** Neurons the backfill leaves for live mail each day: it only spends below NEURON_CAP minus this. */
export const BACKFILL_RESERVE = 2000;
/** Threads read per run: each is one Gmail read, a sort and an embed. */
export const BACKFILL_PER_RUN = 5;
type Get = <T>(url: string) => Promise<T>;

/**
 * Indexes a few more of his past replies: for each sent message, the message before it in its thread is what he answered.
 * The page token is kept in D1 `cursor`; "done" once Gmail has no more. A message that fails is skipped, never retried
 * forever. Returns how many examples it added.
 */
export async function backfillSent(d: Desk, s: Seal & { id(email: string): Promise<string> }, get: Get, now = Date.now()) {
  const cursor = (await d.db.prepare("SELECT value FROM cursor WHERE job = ?").bind(BACKFILL).first<{ value: string }>())?.value;
  if (cursor === "done") return 0;
  const list = await get<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string }>(
    `${GMAIL}/messages?q=${encodeURIComponent("in:sent newer_than:3y")}&maxResults=${BACKFILL_PER_RUN}${cursor ? `&pageToken=${cursor}` : ""}`,
  );
  let added = 0;
  for (const { id, threadId } of list.messages ?? []) {
    // Near the cap: stop where this page started, so the next run tries it again and live mail keeps its share.
    if (!(await canSpend(d.db, SORT_COST + EMBED_COST + BACKFILL_RESERVE, now))) return added;
    if (await has(d, "examples", id)) continue;
    if (await pairOne(d, s, get, id, threadId, now).catch(logged("reply backfill"))) added++;
  }
  await d.db
    .prepare("INSERT INTO cursor (job, value) VALUES (?, ?) ON CONFLICT(job) DO UPDATE SET value = excluded.value")
    .bind(BACKFILL, list.nextPageToken ?? "done")
    .run();
  return added;
}

/** One past reply and the mail before it in its thread, as an example. False when there is nothing to learn or a model failed. */
async function pairOne(d: Desk, s: Seal & { id(email: string): Promise<string> }, get: Get, id: string, threadId: string, now: number) {
  const t = await get<{ messages?: FullMsg[] }>(`${GMAIL}/threads/${threadId}?${THREAD_FIELDS}`);
  const msgs = t?.messages ?? [];
  const i = msgs.findIndex((x) => x.id === id);
  const before = msgs.slice(0, Math.max(0, i)).reverse().find((x) => !x.labelIds?.includes("SENT"));
  if (!before || skipMail(before.payload?.headers ?? [])) return false;
  const from = senderOf(fromOf(before));
  const reply = mailText(msgs[i].payload);
  const incoming = { from, subject: header(before, "subject").slice(0, 300), text: mailText(before.payload) };
  if (!from || OWN.test(from) || !reply || !incoming.text) return false;
  const category = await sortMail(d, incoming, false, now);
  if (category === "vendor") return false;
  const vec = await embed(d, incoming.text, now);
  if (!vec) return false;
  await addExample(d.db, s, { id, person: await s.id(from), source: "hello", category, at: Number(msgs[i].internalDate) || now }, { incoming: incoming.text, reply, subject: incoming.subject }, vec);
  return true;
}

/* ── the one-time re-sort of open mail ── */

export const RESORT = "resort:v1";

/**
 * Sorts the open mail again (state new or drafted) once, so labels from before a sorter fix update: own-domain and
 * no-reply senders become not a lead, the rest are re-run through the sorter. A changed category clears a draft that
 * is not in Gmail yet (it was written for the old one); a draft already in Gmail is left alone. Waits, without
 * marking itself done, when the day's cap cannot cover every row. A row the model now calls "other" keeps its label:
 * "other" is also what a model failure gives. Returns how many rows changed.
 */
export async function resortOpen(d: Desk, s: Seal, isClient: (email: string) => Promise<boolean>, now = Date.now()) {
  const job = d.db.prepare("SELECT value FROM cursor WHERE job = ?").bind(RESORT);
  if ((await job.first<{ value: string }>())?.value === "done") return 0;
  const { results } = await d.db.prepare("SELECT id FROM mail WHERE state IN ('new', 'drafted')").bind().all<{ id: string }>();
  if (!(await canSpend(d.db, SORT_COST * results.length, now))) return 0;
  let changed = 0;
  for (const { id } of results) {
    const m = await openMail(d.db, s, id);
    if (!m) continue;
    const { from } = m.body;
    if (OWN.test(from) || automatedSender(from)) {
      await setState(d.db, id, "not_lead");
      changed++;
      continue;
    }
    const category = await sortMail(d, m.body, await isClient(from).catch(() => false), now);
    if (category === m.category || category === "other") continue;
    if (category === "vendor") await d.db.prepare("UPDATE mail SET category = ?, state = 'not_lead' WHERE id = ?").bind(category, id).run();
    else if (m.draft && !m.draft.gmail) await d.db.prepare("UPDATE mail SET category = ?, draft = NULL, state = 'new' WHERE id = ?").bind(category, id).run();
    else await d.db.prepare("UPDATE mail SET category = ? WHERE id = ?").bind(category, id).run();
    changed++;
  }
  await d.db.prepare("INSERT INTO cursor (job, value) VALUES (?, 'done') ON CONFLICT(job) DO UPDATE SET value = excluded.value").bind(RESORT).run();
  return changed;
}

/* ── tone: his older iCloud replies ── */

export type ToneRow = { year?: string | number; subject?: string; text?: string };
/** Rows per import call, so one call stays well inside a Worker run. */
export const TONE_MAX = 40;

/**
 * His own older replies, with no incoming side: examples that carry his voice only. Sorted by what the reply is
 * about, embedded on the reply. The id is a hash of the text, so importing the file twice adds nothing.
 * No person: anonymised, so delete-a-client does not reach them; they hold only his own words.
 */
export async function importTone(d: Desk, s: Seal, rows: ToneRow[], now = Date.now()) {
  let added = 0;
  for (const r of rows.slice(0, TONE_MAX)) {
    const text = typeof r.text === "string" ? r.text.trim().slice(0, 8000) : "";
    const subject = typeof r.subject === "string" ? r.subject.slice(0, 300) : "";
    if (!text) continue;
    const id = `icloud:${[...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    if (await has(d, "examples", id)) continue;
    if (!(await canSpend(d.db, SORT_COST + EMBED_COST, now))) break;
    const category = await sortMail(d, { from: "", subject, text }, false, now);
    const vec = await embed(d, text, now);
    if (!vec) break;
    const year = Number(r.year);
    const at = Number.isInteger(year) && year > 1990 && year < 2100 ? Date.UTC(year, 6, 1) : now;
    await addExample(d.db, s, { id, person: null, source: "icloud", category, at }, { incoming: "", reply: text, subject }, vec);
    added++;
  }
  return added;
}

