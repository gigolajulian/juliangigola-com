/* ── Contacts: filling the list from what is already there ────────
 * Run from the cron after the sent-mail backfill (`app/api/leads/reply`), a
 * little each time, with no Gmail call:
 * - Leads: every lead and every person on one, 25 leads a run, walking KV's
 *   list with a cursor kept in D1 `cursor`. No model: the role is the lead's
 *   form type or the person's role line, read by keyword. When the walk
 *   ends it waits for the next UTC day, then starts over, so new leads and
 *   people get in daily.
 * - Past mail: people in the reply desk's mail with no contact yet, oldest
 *   first, 10 a run, through `noteContact` (one model call at most each) and
 *   only while the neuron meter has room beyond the live mail's reserve.
 * Nothing here logs a name, an address or a subject (PRIV-2).
 * ─────────────────────────────────────────────────────────────── */
import type { Sealer } from "@/lib/seal";
import type { InboxKV as KV } from "@/lib/kv";
import { LEAD_PREFIX, leadIdOf, type Lead } from "../leads";
import { mailable } from "../lead-crm";
import { readLead } from "../lead-store";
import { logged } from "@/lib/utils";
import { keywordRole } from "./contacts";
import { upsertContact } from "./contacts-store";
import { BACKFILL_RESERVE, noteContact, ROLE_COST, type Desk } from "./ingest";
import { canSpend, type MailBody } from "./store";

export const CONTACTS_LEADS = "contacts:leads";
export const LEADS_PER_RUN = 25;
export const MAIL_PER_RUN = 10;

const day = (now: number) => new Date(now).toISOString().slice(0, 10);
const ms = (iso: string | undefined) => (iso && Date.parse(iso)) || undefined;

/** One lead, and each person on it, as contacts. */
async function noteLead(d: Desk, s: Sealer, id: string, l: Lead) {
  const last = ms(l.lastAt) ?? ms(l.events.at(-1)?.at) ?? Date.now();
  const first = Math.min(ms(l.firstAt) ?? last, last);
  const inbound = l.events.at(-1)?.kind !== "replied";
  const handle = (l.ig ?? (l.email.startsWith("ig:") ? l.email.slice(3) : "")).replace(/^@/, "").toLowerCase();
  const text = `${l.kind ?? ""} ${l.snippet ?? ""}`;
  const hasMail = mailable(l.email);
  await upsertContact(d.db, s, hasMail ? await s.id(l.email) : id, {
    at: last,
    firstAt: first,
    inbound,
    lead: id,
    role: keywordRole(text) ?? undefined,
    body: {
      name: l.name,
      email: hasMail ? l.email : "",
      what: (l.kind ?? "").slice(0, 140),
      links: handle && /^[a-z0-9._]{1,30}$/.test(handle) ? [`@${handle}`] : [],
    },
  });
  for (const p of l.people ?? []) {
    if (!p.email || !mailable(p.email)) continue;
    await upsertContact(d.db, s, await s.id(p.email), {
      at: last,
      firstAt: first,
      inbound,
      lead: id,
      role: keywordRole(p.role ?? "") ?? undefined,
      body: { name: p.name ?? "", email: p.email },
    });
  }
}

/** The next page of leads. Returns how many leads it read. */
async function leadsPass(d: Desk, s: Sealer, kv: KV, now: number) {
  const at = (await d.db.prepare("SELECT value FROM cursor WHERE job = ?").bind(CONTACTS_LEADS).first<{ value: string }>())?.value;
  if (at === `done:${day(now)}`) return 0;
  const listed = await kv.list({ prefix: LEAD_PREFIX, limit: LEADS_PER_RUN, cursor: at && !at.startsWith("done:") ? at : undefined });
  let read = 0;
  for (const { name } of listed.keys) {
    const id = leadIdOf(name);
    try {
      if ((await kv.get(`gone:${id}`)) !== null) continue;
      const lead = await readLead(kv, s, id);
      if (!lead) continue;
      await noteLead(d, s, id, lead);
      read++;
    } catch (e) {
      // One lead that will not open must not stop the rest.
      logged("contacts lead")(e);
    }
  }
  await d.db
    .prepare("INSERT INTO cursor (job, value) VALUES (?, ?) ON CONFLICT(job) DO UPDATE SET value = excluded.value")
    .bind(CONTACTS_LEADS, listed.list_complete ? `done:${day(now)}` : listed.cursor)
    .run();
  return read;
}

type Group = { person: string; first: number; last: number; n: number };

/** People in the reply desk's mail with no contact yet, oldest first. Returns how many it added. */
async function mailPass(d: Desk, s: Sealer, now: number) {
  const { results } = await d.db
    .prepare(
      `SELECT person, MIN(received) AS first, MAX(received) AS last, COUNT(*) AS n FROM mail
       WHERE state != 'not_lead' AND category != 'vendor' AND person NOT IN (SELECT person FROM contacts)
       GROUP BY person ORDER BY first LIMIT ?`,
    )
    .bind(MAIL_PER_RUN)
    .all<Group>();
  let added = 0;
  for (const g of results) {
    // The model call is the cost: stop where the live mail's share starts, and try again next run.
    if (!(await canSpend(d.db, ROLE_COST + BACKFILL_RESERVE, now))) break;
    const newest = await d.db
      .prepare("SELECT state, sealed FROM mail WHERE person = ? AND state != 'not_lead' AND category != 'vendor' ORDER BY received DESC LIMIT 1")
      .bind(g.person)
      .first<{ state: string; sealed: string }>();
    if (!newest) continue;
    try {
      await noteContact(d, s, await s.open<MailBody>(newest.sealed), g.person, g.last, { firstAt: g.first, mailCount: g.n, inbound: newest.state !== "replied" }, now);
      added++;
    } catch (e) {
      logged("contacts mail")(e);
    }
  }
  return added;
}

/** One run of both passes. Each is its own try/catch in the caller's eyes: the first failing does not skip the second. */
export async function backfillContacts(d: Desk, s: Sealer, kv: KV, now = Date.now()) {
  const leads = await leadsPass(d, s, kv, now).catch((e) => (logged("contacts leads pass")(e), 0));
  const mail = await mailPass(d, s, now).catch((e) => (logged("contacts mail pass")(e), 0));
  return { leads, mail };
}
