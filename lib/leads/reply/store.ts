/* ── the reply desk's store: D1 `jg-mail` ─────────────────────────
 * Schema: `migrations/jg-mail/0001_reply_desk.sql`. Anything a person wrote
 * is sealed with LEADS_KEY before it is written; rows carry only ids,
 * categories, states and times in the clear. `person` is the sealer's id
 * for the address, so deleting a client removes every row of theirs.
 * Mail is kept a year (`sweep`); examples stay until the client is deleted.
 * ─────────────────────────────────────────────────────────────── */
import type { Seal } from "@/lib/seal";
import { contactOf } from "./contacts-store";
import type { Category } from "./sort";

/** The slice of D1 this store uses, so tests can run it on node:sqlite. */
export type MailDb = {
  prepare(sql: string): {
    bind(...v: unknown[]): {
      run(): Promise<unknown>;
      all<T>(): Promise<{ results: T[] }>;
      first<T>(): Promise<T | null>;
    };
  };
};

export type MailState = "new" | "drafted" | "replied" | "not_lead";
export type MailBody = { from: string; name?: string; subject: string; text: string };
export type Mail = { id: string; thread: string | null; person: string; category: Category; state: MailState; received: number };

export const YEAR_MS = 365 * 864e5;

/** Stores one email, sealed. A repeat (the same Gmail id) changes nothing. */
export async function addMail(db: MailDb, s: Seal, m: Mail, body: MailBody) {
  await db
    .prepare("INSERT OR IGNORE INTO mail (id, thread, person, category, state, received, sealed) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(m.id, m.thread, m.person, m.category, m.state, m.received, await s.seal(body))
    .run();
}

/** The desk's list, newest first, opened. Not-a-lead rows only when asked for. */
export async function listMail(db: MailDb, s: Seal, { notLead = false, limit = 100 } = {}) {
  const { results } = await db
    .prepare(`SELECT id, thread, person, category, state, received, sealed FROM mail WHERE state ${notLead ? "=" : "!="} 'not_lead' ORDER BY received DESC LIMIT ?`)
    .bind(limit)
    .all<Mail & { sealed: string }>();
  return Promise.all(results.map(async ({ sealed, ...m }) => ({ ...m, body: await s.open<MailBody>(sealed) })));
}

/** Moves one email's state (drafted, replied, not a lead). */
export const setState = (db: MailDb, id: string, state: MailState) => db.prepare("UPDATE mail SET state = ? WHERE id = ?").bind(state, id).run();

/** Deletes a client from the reply desk: their mail, every example learned from them and their contact row. */
export async function forgetPerson(db: MailDb, person: string) {
  await db.prepare("DELETE FROM mail WHERE person = ?").bind(person).run();
  await db.prepare("DELETE FROM examples WHERE person = ?").bind(person).run();
  await db.prepare("DELETE FROM contacts WHERE person = ?").bind(person).run();
}

/** Everything the desk holds for one person, opened: for a privacy export. Drafts are left out (not theirs). */
export async function personRows(db: MailDb, s: Seal, person: string) {
  const mail = (await db.prepare("SELECT id, category, state, received, sealed FROM mail WHERE person = ? ORDER BY received").bind(person).all<{ id: string; category: Category; state: MailState; received: number; sealed: string }>()).results;
  const ex = (await db.prepare("SELECT id, category, at, sealed FROM examples WHERE person = ? ORDER BY at").bind(person).all<{ id: string; category: Category; at: number; sealed: string }>()).results;
  return {
    mail: await Promise.all(mail.map(async ({ sealed, ...m }) => ({ ...m, received: new Date(m.received).toISOString(), ...(await s.open<MailBody>(sealed)) }))),
    examples: await Promise.all(ex.map(async ({ sealed, ...e }) => ({ ...e, at: new Date(e.at).toISOString(), ...(await s.open<ExampleBody>(sealed)) }))),
    contact: await contactOf(db, s, person),
  };
}

/** Clears mail older than a year. Run from the cron; cheap when there is nothing to clear. */
export const sweep = (db: MailDb, now = Date.now()) => db.prepare("DELETE FROM mail WHERE received < ?").bind(now - YEAR_MS).run();

/* ── examples: what the drafts copy ── */

export type Source = "hello" | "sent" | "icloud";
export type ExampleBody = { incoming: string; reply: string; subject?: string };
/** How much each source counts: his hello@ replies and desk sends over older personal mail. */
export const SOURCE_WEIGHT: Record<Source, number> = { hello: 1, sent: 1, icloud: 0.7 };

export async function addExample(
  db: MailDb,
  s: Seal,
  e: { id: string; person: string | null; source: Source; category: Category; at: number },
  body: ExampleBody,
  vec: number[],
) {
  await db
    .prepare("INSERT OR REPLACE INTO examples (id, person, source, category, at, sealed, vec) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(e.id, e.person, e.source, e.category, e.at, await s.seal(body), await s.seal(vec))
    .run();
}

const cosine = (a: number[], b: number[]) => {
  let dot = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return x && y ? dot / Math.sqrt(x * y) : 0;
};

/** How much an example's age counts against it: a little from the start, down to 0.8 at four years and older. */
const recency = (at: number, now: number) => Math.max(0.8, 1 - Math.max(0, (now - at) / YEAR_MS) * 0.05);
/** How much an example from another category counts: the sorter files many real quotes as "other". */
export const OTHER_CATEGORY = 0.85;
/** The bonus a long reply gets, at most: a whole quote teaches more than a two-line answer. */
const LONG_BONUS = 0.1;
const LONG_CHARS = 2500;
/** Candidates opened for the length bonus; the rest are never decrypted. */
const SHORTLIST = 12;

/**
 * The `k` past exchanges closest to `vec`, from any category, one in this category counting most.
 * Scored by similarity times source weight times recency times category, then the closest few are opened and a
 * long reply gets up to 10% more. Opens only the shortlist.
 * shortcut: scans every example's vector in the Worker; past a few thousand examples, move to Vectorize.
 */
export async function nearest(db: MailDb, s: Seal, category: Category, vec: number[], k = 3, now = Date.now()) {
  const { results: pool } = await db
    .prepare("SELECT id, source, category, at, sealed, vec FROM examples WHERE 1 = ?")
    .bind(1)
    .all<{ id: string; source: Source; category: Category; at: number; sealed: string; vec: string }>();
  const scored = await Promise.all(
    pool.map(async (r) => ({
      r,
      score: cosine(vec, await s.open<number[]>(r.vec)) * SOURCE_WEIGHT[r.source] * recency(r.at, now) * (r.category === category ? 1 : OTHER_CATEGORY),
    })),
  );
  const short = await Promise.all(
    scored
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(k, SHORTLIST))
      .map(async ({ r, score }) => {
        const body = await s.open<ExampleBody>(r.sealed);
        return { id: r.id, source: r.source, category: r.category, at: r.at, score: score * (1 + LONG_BONUS * Math.min(1, body.reply.length / LONG_CHARS)), ...body };
      }),
  );
  return short.sort((a, b) => b.score - a.score).slice(0, k);
}

/* ── the neuron meter ── */

/** The hard cap: AI stops here, of Workers AI's free 10,000 a day, and the desk drafts from templates. */
export const NEURON_CAP = 9000;
const day = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Neurons spent today (UTC, when Workers AI's free allowance resets). */
export async function spent(db: MailDb, now = Date.now()) {
  return (await db.prepare("SELECT neurons FROM meter WHERE day = ?").bind(day(now)).first<{ neurons: number }>())?.neurons ?? 0;
}

/** Whether `cost` more neurons fit under the cap today. */
export const canSpend = async (db: MailDb, cost: number, now = Date.now()) => (await spent(db, now)) + cost <= NEURON_CAP;

/** Adds what a call used to today's count. */
export const spend = (db: MailDb, neurons: number, now = Date.now()) =>
  db
    .prepare("INSERT INTO meter (day, neurons) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET neurons = neurons + excluded.neurons")
    .bind(day(now), Math.max(0, Math.ceil(neurons)))
    .run();
