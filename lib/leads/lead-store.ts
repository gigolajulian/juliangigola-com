/* Reading, writing and pushing leads (KV, LEADS_KEY, web push). Server only: the
 * desk's components import the pure model from `lib/leads/leads.ts`. */
import { canonicalEmail } from "@/lib/seal";
import { sealerFor, type Sealer, type SealKeys } from "@/lib/seal";
import { notify, pushFor } from "./lead-push";
import { appendLog, forgetLog, newEvents } from "./activity-log";
import {
  applyLeadEvent,
  LEAD_PREFIX,
  leadIdOf,
  leadStoreKey,
  leadSummary,
  LEAD_VERSION,
  trashDaysLeft,
  upgradeLead,
  type Change,
  type Lead,
  type LeadSummary,
  type Person,
  type Sent,
} from "./leads";
import { mailable } from "./lead-crm";
import { everyKey, type InboxKV as KV } from "@/lib/kv";
import { logged } from "@/lib/utils";
import { forgetPerson, type MailDb } from "./reply/store";
import { later } from "@/lib/later";
import { alertLater } from "@/lib/email/error-alert";

/** Where leads live: the INBOX namespace, sealed with LEADS_KEY. */
export type LeadStore = SealKeys & { INBOX?: KV; VAPID_KEY?: string };

/** One lead, opened. Null when it is not there; throws when it cannot be opened (a rotated LEADS_KEY). */
export async function readLead(kv: KV, s: Sealer, id: string): Promise<Lead | null> {
  const raw = await kv.get(leadStoreKey(id));
  return raw ? upgradeLead(await s.open<Lead>(raw)) : null;
}

/** What a route answers, with status 500, for a lead that is there but will not open (a rotated LEADS_KEY). */
export const UNOPENABLE = "That lead cannot be opened. LEADS_KEY may have changed.";

/** `readLead` for a route: a lead that will not open is logged under `label` and reads as undefined, so the route answers JSON. */
export const openLead = (kv: KV, s: Sealer, id: string, label = "lead open"): Promise<Lead | null | undefined> =>
  readLead(kv, s, id).catch(logged(label, id));

/** Leads opened at once by `everyLead`: a cold KV read is about 10 ms, so 400 leads one by one kept Today waiting
    about 4 s (audit 8853ae1). */
const OPEN_BATCH = 16;

/** Every lead, opened in full: for the numbers and the export, never the list.
    A lead that will not open (a rotated LEADS_KEY, a newer build's shape) is logged, mailed to hello@ and left out, so
    one bad record never fails the rest. `strict` throws instead: a copy that replaces the whole Sheet must not drop rows. */
export async function everyLead(inbox: KV, seal: Sealer, { strict = false } = {}) {
  const out: (Lead & { id: string })[] = [];
  let skipped = 0;
  const ids: string[] = [];
  for await (const k of everyKey(inbox, LEAD_PREFIX)) ids.push(leadIdOf(k.name));
  // shortcut: still one read per lead, OPEN_BATCH at a time; open-task counts in the list metadata if Today slows again.
  for (let i = 0; i < ids.length; i += OPEN_BATCH) {
    const batch = ids.slice(i, i + OPEN_BATCH);
    const opened = await Promise.all(batch.map((id) => openLead(inbox, seal, id, "lead skipped")));
    opened.forEach((l, j) => {
      if (l) out.push(Object.assign(l, { id: batch[j] }));
      else if (l === undefined) skipped++;
    });
  }
  if (skipped) {
    await alertLater("leads skipped", `${skipped} lead(s) would not open`);
    if (strict) throw new Error(`${skipped} lead(s) would not open; not copied`);
  }
  return out;
}

/** A summary from the list's metadata, or null (logged) when it will not open. */
const openSummary = (seal: Sealer, name: string, sealed: string) =>
  seal.open<LeadSummary>(sealed).catch((e: unknown) => (console.error("lead summary skipped", name, String(e)), null));

/** Bytes the sealed summary may take: KV metadata holds 1024, as JSON. */
const META_MAX = 1000;
/** What a summary gives up, in order, when non-Latin text makes it too big:
    the message, then most of the name, then most of the address. */
const SHRINK: ((m: LeadSummary) => LeadSummary)[] = [
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  ({ snippet, dueText, ...m }) => ({ ...m, ...(m.licence ? { licence: { ...m.licence, use: "" } } : {}) }),
  (m) => ({ ...m, name: m.name.slice(0, 24) }),
  (m) => ({ ...m, name: m.name.slice(0, 8), email: m.email.slice(0, 40) }),
];

/** One lead, sealed, with its sealed summary as the metadata the list reads.
    The summary shrinks until it fits, so a long CJK name and message never
    make the put throw and the lead go unrecorded.
    `from`: the lead before this write (null for a new one); its new events go to the activity log. Left out (a move, a backfill), nothing is logged. */
export async function writeLead(kv: KV, s: Sealer, id: string, given: Lead, from?: Lead | null): Promise<Lead> {
  const lead = { ...given, v: LEAD_VERSION, rev: (given.rev ?? 0) + 1 };
  let summary = leadSummary(lead);
  let meta = await s.seal(summary);
  for (const cut of SHRINK) {
    if (JSON.stringify({ s: meta }).length <= META_MAX) break;
    summary = cut(summary);
    meta = await s.seal(summary);
  }
  await kv.put(leadStoreKey(id), await s.seal(lead), { metadata: { s: meta } });
  // The log never blocks the lead: it is already stored.
  if (from !== undefined) await appendLog(kv, s, id, lead, newEvents(from?.events, lead.events)).catch(logged("activity log"));
  return lead;
}

const CANON = "leads:canon";
/**
 * Once: moves each lead stored before ids ignored Gmail dots and "+tags"
 * (`canonicalEmail` in lib/seal.ts) to its new id. A lead whose
 * new id is already taken stays put, for Merge on the desk. Returns how many moved.
 */
export async function canonLeads(kv: KV, s: Sealer): Promise<number> {
  if ((await kv.get(CANON)) !== null) return 0;
  let moved = 0;
  for await (const k of everyKey(kv, LEAD_PREFIX)) {
    // A lead that will not open stays put, like one whose new id is taken.
    const lead = await readLead(kv, s, leadIdOf(k.name)).catch((e: unknown) => (console.error("canon lead", k.name, String(e)), null));
    if (!lead?.email.includes("@")) continue;
    const id = await s.id(lead.email);
    if (leadStoreKey(id) === k.name || (await kv.get(leadStoreKey(id))) !== null) continue;
    await writeLead(kv, s, id, lead);
    await kv.delete(k.name);
    moved++;
  }
  await kv.put(CANON, new Date().toISOString());
  return moved;
}

/** Every lead's summary from the list's metadata, newest first, each with its id, read only. A lead 30 days in
    the trash is left out and its id given in `expired`, for the caller to bury (`buryLead`). A summary that will
    not open is logged and left out. */
export async function leadSummaries(kv: KV, seal: Sealer, now: number): Promise<{ leads: LeadSummary[]; expired: string[] }> {
  const leads: LeadSummary[] = [];
  const expired: string[] = [];
  for await (const k of everyKey<{ s?: string }>(kv, LEAD_PREFIX)) {
    const one = k.metadata?.s ? await openSummary(seal, k.name, k.metadata.s) : null;
    if (!one) continue;
    if (one.trashedAt && trashDaysLeft(one.trashedAt, now) <= 0) expired.push(leadIdOf(k.name));
    else leads.push({ ...one, id: leadIdOf(k.name) });
  }
  return { leads: leads.sort((a, b) => b.lastAt.localeCompare(a.lastAt)), expired };
}

/** The ids of every lead in the trash, from the list's metadata. */
export async function trashedIds(kv: KV, seal: Sealer): Promise<string[]> {
  const ids: string[] = [];
  for await (const k of everyKey<{ s?: string }>(kv, LEAD_PREFIX)) {
    if (k.metadata?.s && (await openSummary(seal, k.name, k.metadata.s))?.trashedAt) ids.push(leadIdOf(k.name));
  }
  return ids;
}

/** A lead deleted for good: its record, a `gone:` tombstone for it and for every address on it (theirs, and the
    people's unless one has a lead of their own or is on another live lead), so none of them comes back as a new lead, reply desk mail or
    contact; its activity log when `seal` can open it; and, given the reply desk's `mail` db, every reply desk row
    of those same ids (read before the record goes). A desk delete that fails throws before the record goes, so
    emptying the trash tries again rather than leaving their mail. */
export async function buryLead(kv: KV, seal: Sealer | undefined, id: string, mail?: MailDb) {
  let ids = [id];
  if (seal) {
    const lead = await readLead(kv, seal, id).catch(logged("bury people"));
    // Their own address too: a lead id made under an older key is not the id their mail and contact rows carry now.
    const emails = [...(lead && mailable(lead.email) ? [lead.email] : []), ...(lead?.people ?? []).filter((p) => p.email?.includes("@")).map((p) => p.email)];
    // Someone with a lead of their own, or on another live lead, is still around: their rows and mail stay.
    const seen = await Promise.all(emails.map(async (e) => ({ e, p: await seal.id(e), at: await findLead(kv, seal, e) })));
    const kept = new Set(seen.filter(({ at }) => at.lead && at.id !== id).map(({ p }) => p));
    // `person:` holds one lead per address (the last saved). One pointing here may hide another lead listing them:
    // look through the rest, and point it there.
    const unsure = seen.filter(({ p }) => p !== id && !kept.has(p));
    if (unsure.length) {
      // shortcut: reads every lead, fine for a trash emptied by hand; a reverse index if buries ever run in bulk.
      const rest = (await everyLead(kv, seal)).filter((l) => l.id !== id);
      for (const { e, p } of unsure) {
        const other = rest.find((l) => hasPerson(l, e));
        if (!other) continue;
        await kv.put(personKey(p), other.id);
        kept.add(p);
      }
    }
    ids = [id, ...new Set(seen.map(({ p }) => p).filter((p) => p !== id && !kept.has(p)))];
    if (mail) await Promise.all(ids.map((p) => forgetPerson(mail, p)));
  }
  await Promise.all([kv.delete(leadStoreKey(id)), ...ids.map((g) => kv.put(`gone:${g}`, "")), seal ? forgetLog(kv, seal, id) : null]);
}

/** Whether someone was deleted for good. Every key generation, as `importNotion` checks: `s.id` alone misses a tombstone from before a key change. */
export const isGone = async (kv: KV, s: Sealer, email: string) =>
  (await Promise.all((await s.ids(email)).map((i) => kv.get(`gone:${i}`)))).some((v: unknown) => v !== null);

/** A person's address on someone else's lead (`Lead.people`) points at that lead's id. The key is the
    HMAC of the address, like a lead's own, so no address shows in a key listing. */
export const personKey = (hash: string) => `person:${hash}`;

/** The lead an address belongs to: its own record first, else the lead it is a person on.
    An alias whose lead is gone or no longer lists the address is ignored, so a new lead starts at the address's own id. */
export async function findLead(kv: KV, s: Sealer, email: string): Promise<{ id: string; lead: Lead | null }> {
  const own = await s.id(email);
  const lead = await readLead(kv, s, own);
  if (lead) return { id: own, lead };
  const to = await kv.get(personKey(own));
  const other = to ? await readLead(kv, s, to) : null;
  return other && hasPerson(other, email) ? { id: to!, lead: other } : { id: own, lead: null };
}

/** Whether an address is on a lead already, as its own record or as a person on one. False when leads can't be read. */
export async function onLead(env: LeadStore, email: string): Promise<boolean> {
  const seal = await sealerFor(env);
  if (!env.INBOX || !seal || !email.includes("@")) return false;
  try {
    return !!(await findLead(env.INBOX, seal, email)).lead;
  } catch (e) {
    console.error("lead lookup", String(e));
    return false;
  }
}

/** Whether the lead still lists this address: an alias left behind (a lead recreated at the same id, a failed cleanup) routes nothing. */
export const hasPerson = (lead: Lead, email: string) => !!lead.people?.some((p) => canonicalEmail(p.email) === canonicalEmail(email));

/** Points every person on the lead at it, and drops the aliases of people taken off it (only those still pointing here). */
export async function linkPeople(kv: KV, s: Sealer, id: string, now: Person[] = [], was: Person[] = []): Promise<void> {
  const keep = new Set(await Promise.all(now.map((p) => s.id(p.email))));
  await Promise.all([...keep].map((h) => kv.put(personKey(h), id)));
  for (const p of was) {
    const h = await s.id(p.email);
    if (!keep.has(h) && (await kv.get(personKey(h))) === id) await kv.delete(personKey(h));
  }
}

/** Who gets a copy of gallery and delivery mail sent to `to`: the people on that lead who have it on, and the
    lead's own address when the gallery went to one of its people. Never `to` itself. */
export async function copiesFor(kv: KV, s: Sealer, to: string): Promise<string[]> {
  const { lead } = await findLead(kv, s, to);
  if (!lead) return [];
  const all = [lead.email, ...(lead.people ?? []).filter((p) => p.cc !== false).map((p) => p.email)];
  const seen = new Set([canonicalEmail(to)]);
  return all.filter((e) => mailable(e) && !seen.has(canonicalEmail(e)) && !!seen.add(canonicalEmail(e)));
}

/** Logs a mail the site sent against the person it was about. Never throws. */
export const logMail = (env: LeadStore, email: string | undefined, subject: string, mail: Sent) =>
  recordLead(env, email ?? "", { event: { at: new Date().toISOString(), kind: "mail", note: subject, mail } });

/**
 * Folds one event into the person's record and stores it, sealed. Without
 * LEADS_KEY nothing is recorded: never a lead in the clear.
 * shortcut: read, fold, write is not atomic, so two events for the same
 * person in the same second can lose one. Webhooks and the form for one
 * person are minutes apart; a Durable Object if that ever changes.
 * Never throws (the enquiry form calls it without waiting). Says what happened:
 * written (with the lead as stored), same (already there), skipped (no inbox
 * or no address), or failed (no key, or the read or write threw; logged).
 */
export type Recorded = { status: "written"; lead: Lead; id: string } | { status: "same" | "skipped" | "failed" };
/** Past a failed lead write, the wait before reading and writing again: KV takes one write a second to a key. */
export const LEAD_RETRY_MS = 1100;

export async function recordLead(env: LeadStore, email: string, change: Change | Change[], o: { /** Only onto a lead that is there: it starts none. */ known?: boolean } = {}): Promise<Recorded> {
  const seal = await sealerFor(env);
  if (!env.INBOX || !email.includes("@")) return { status: "skipped" };
  if (!seal) {
    console.error("lead", "LEADS_KEY unset or malformed, not recorded");
    return { status: "failed" };
  }
  const changes = Array.isArray(change) ? change : [change];
  const once = async () => {
    // Mail from the art director lands on the client's lead (`findLead`).
    const { id, lead: before } = await findLead(env.INBOX!, seal, email);
    if (o.known && !before) return { status: "skipped" } as const;
    const after = changes.reduce<Lead | null>((l, c) => applyLeadEvent(l, email, c), before);
    if (!after || after === before) return { status: "same" } as const;
    // As stored, its new `rev` too: a page that takes it can write next.
    return { status: "written", lead: await writeLead(env.INBOX!, seal, id, after, before), id } as const;
  };
  let out: Awaited<ReturnType<typeof once>>;
  try {
    out = await once();
  } catch (e) {
    // A second write to the key within a second is refused: read again and write once more.
    console.error("lead, retrying", String(e));
    await new Promise((go) => setTimeout(go, LEAD_RETRY_MS));
    try {
      out = await once();
    } catch (e2) {
      console.error("lead, not recorded", String(e2));
      // Most callers go on without the answer (a hand payment, a stuck deposit flag): hello@ hears of it here.
      await alertLater("lead not recorded", e2);
      return { status: "failed" };
    }
  }
  if (out.status === "written") {
    // Something reached the site: ping his devices (`lib/leads/lead-push.ts`).
    for (const c of changes) {
      const push = pushFor(out.lead, c.event, out.id);
      if (push && env.VAPID_KEY) await later(notify(env.INBOX, env.VAPID_KEY, push));
    }
  }
  return out;
}

/** A gallery's "proofs" opens taken off a person's lead (a visit he forgot, his own test). A lead made only of
    this gallery's opens, with nothing of his on it, goes with them. */
export async function dropProofOpens(kv: KV, s: Sealer, email: string, token: string) {
  // Through `findLead`, like `recordLead`: an open from a person's other address landed on the lead that lists it.
  const { id, lead } = await findLead(kv, s, email);
  const events = lead?.events.filter((e) => !(e.kind === "proofs" && e.ref === token));
  if (lead && events && events.length < lead.events.length) {
    if (events.length || lead.notes || lead.remind || lead.invoices?.length || lead.deposit || lead.people?.length)
      await writeLead(kv, s, id, { ...lead, events });
    else await kv.delete(leadStoreKey(id));
  }
}
