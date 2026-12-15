/* ── the Contacts store: D1 `jg-mail`, table `contacts` ───────────
 * Schema: `migrations/jg-mail/0003_contacts.sql`. One row per person, keyed by
 * the sealer's id of their address, so deleting a client (`forgetPerson`)
 * takes their contact with it. The columns carry ids, role, times and counts;
 * everything a person wrote or is lives sealed in ContactBody.
 * The sync only ever fills gaps: Julian's role, notes, tags and city edits
 * are his, and a role he picked (`role_by` "you") is never changed by it.
 * Roles and their keywords: `contacts.ts`. Fill from mail: `ingest.ts`
 * `noteContact`. Fill from leads and old mail: `contacts-sync.ts`.
 * ─────────────────────────────────────────────────────────────── */
import type { Seal } from "@/lib/seal";
import { isRole, type Contact, type ContactBody, type Role } from "./contacts";
import type { MailDb } from "./store";

type Row = {
  person: string;
  role: string;
  role_by: string;
  first: number;
  last: number;
  mail: number;
  last_in: number;
  hidden: number;
  lead: string | null;
  sealed: string;
};
const COLS = "person, role, role_by, first, last, mail, last_in, hidden, lead, sealed";
const EMPTY: ContactBody = { name: "", email: "", links: [], city: "", what: "", notes: "", tags: [] };
export const MAX_LINKS = 8;

const open = async (s: Seal, r: Row): Promise<Contact> => ({
  person: r.person,
  role: isRole(r.role) ? r.role : "unknown",
  roleBy: r.role_by === "you" ? "you" : "ai",
  first: r.first,
  last: r.last,
  mail: r.mail,
  lastIn: !!r.last_in,
  hidden: !!r.hidden,
  lead: r.lead,
  ...EMPTY,
  ...(await s.open<Partial<ContactBody>>(r.sealed)),
});

const rowOf = (db: MailDb, person: string) => db.prepare(`SELECT ${COLS} FROM contacts WHERE person = ?`).bind(person).first<Row>();

/** Every write is a compare-and-swap on `sealed` (a fresh IV each seal, so it changes on every write): a sync and his
    edit landing together never overwrite each other. The one that lost reads the row again and redoes its change.
    Whether a write landed is D1's own count of changed rows, never a re-read: a write between ours and the read would
    look like a loss and add the mail count twice. */
const TRIES = 4;
const landed = (r: unknown) => ((r as { meta?: { changes?: number } } | null)?.meta?.changes ?? 0) > 0;

/** One contact, opened, or null. */
export async function contactOf(db: MailDb, s: Seal, person: string): Promise<Contact | null> {
  const r = await rowOf(db, person);
  return r ? open(s, r) : null;
}

/** What one sighting of a person brings: when, who spoke last, and whatever the sealed fields can be filled from. */
export type Seen = {
  at: number;
  /** An earlier time than `at` (a lead's first event), when the sighting covers a span. */
  firstAt?: number;
  /** Whether it was theirs (a mail or a lead's message) and not Julian's. */
  inbound: boolean;
  mailCount?: number;
  lead?: string | null;
  role?: Role;
  roleBy?: "ai" | "you";
  body: Partial<ContactBody>;
};

/**
 * Adds a person or merges a sighting into their row. Times widen (first is the earliest, last the latest, and
 * who spoke last follows the newest), mail counts add up, the lead stays once set. The role changes only while
 * it is the sync's own (`role_by` "ai") and the new one says something. Name, email, city and what fill only
 * when empty, links join (eight at most), notes and tags are never touched here.
 */
export async function upsertContact(db: MailDb, s: Seal, person: string, seen: Seen) {
  const b = seen.body;
  const first = seen.firstAt ?? seen.at;
  for (let tries = 0; tries < TRIES; tries++) {
    const row = await rowOf(db, person);
    if (!row) {
      const body: ContactBody = { ...EMPTY, name: b.name ?? "", email: b.email ?? "", city: b.city ?? "", what: b.what ?? "", links: [...new Set(b.links ?? [])].slice(0, MAX_LINKS) };
      const mine = await s.seal(body);
      // Two first sightings at once: the second insert is ignored and merges as an update on the next try.
      const r = await db
        .prepare(`INSERT OR IGNORE INTO contacts (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
        .bind(person, seen.role ?? "unknown", seen.roleBy ?? "ai", Math.min(first, seen.at), seen.at, seen.mailCount ?? 0, seen.inbound ? 1 : 0, seen.lead ?? null, mine)
        .run();
      if (landed(r)) return;
      continue;
    }
    const old = { ...EMPTY, ...(await s.open<Partial<ContactBody>>(row.sealed)) };
    const body: ContactBody = {
      ...old,
      name: old.name || b.name || "",
      email: old.email || b.email || "",
      city: old.city || b.city || "",
      what: old.what || b.what || "",
      links: [...new Set([...old.links, ...(b.links ?? [])])].slice(0, MAX_LINKS),
    };
    const role = row.role_by === "ai" && seen.role && seen.role !== "unknown" ? seen.role : row.role;
    const mine = await s.seal(body);
    // Times and counts against the row as it is now (`noteSent` moves them without touching `sealed`).
    const r = await db
      .prepare(
        `UPDATE contacts SET role = ?, first = MIN(first, ?), last = MAX(last, ?), mail = mail + ?,
         last_in = CASE WHEN ? >= last THEN ? ELSE last_in END, lead = COALESCE(lead, ?), sealed = ? WHERE person = ? AND sealed = ?`,
      )
      .bind(role, Math.min(first, seen.at), seen.at, seen.mailCount ?? 0, seen.at, seen.inbound ? 1 : 0, seen.lead ?? null, mine, person, row.sealed)
      .run();
    if (landed(r)) return;
  }
  throw new Error("contact busy: changed under every try");
}

/** Julian answered them: the latest thing is now his. Only when they are already a contact, and only if it is newer. */
export const noteSent = (db: MailDb, person: string, at: number) =>
  db.prepare("UPDATE contacts SET last = ?, last_in = 0 WHERE person = ? AND last <= ?").bind(at, person, at).run();

/** Everyone, newest sign of them first, opened. A row that will not open (a rotated LEADS_KEY) is left out and logged. */
export async function listContacts(db: MailDb, s: Seal): Promise<Contact[]> {
  const { results } = await db.prepare(`SELECT ${COLS} FROM contacts ORDER BY last DESC`).bind().all<Row>();
  const opened = await Promise.all(
    results.map((r) =>
      open(s, r).catch((e: unknown) => (console.error("contacts: a row will not open", String(e)), null)),
    ),
  );
  return opened.filter((c): c is Contact => !!c);
}

/** What Julian can change. Unknown input, so the route can hand the request body straight over. */
export type ContactPatch = { role?: unknown; city?: unknown; notes?: unknown; tags?: unknown; hidden?: unknown };

/** Julian's edits. "unknown": no such person. "invalid": a field out of its limits (role off the list, notes over
    2,000 characters, more than 12 tags or one over 30, city over 40) or nothing to change. */
export async function setContact(db: MailDb, s: Seal, person: string, patch: ContactPatch): Promise<Contact | "unknown" | "invalid"> {
  const { role, city, notes, tags, hidden } = patch;
  const bad =
    (role !== undefined && !isRole(role)) ||
    (city !== undefined && (typeof city !== "string" || city.length > 40)) ||
    (notes !== undefined && (typeof notes !== "string" || notes.length > 2000)) ||
    (tags !== undefined && (!Array.isArray(tags) || tags.length > 12 || tags.some((t) => typeof t !== "string" || t.length > 30))) ||
    (hidden !== undefined && typeof hidden !== "boolean") ||
    [role, city, notes, tags, hidden].every((v) => v === undefined);
  if (bad) return "invalid";
  for (let tries = 0; tries < TRIES; tries++) {
    const row = await rowOf(db, person);
    if (!row) return "unknown";
    const old = { ...EMPTY, ...(await s.open<Partial<ContactBody>>(row.sealed)) };
    const body: ContactBody = {
      ...old,
      ...(city !== undefined ? { city: (city as string).trim() } : {}),
      ...(notes !== undefined ? { notes: notes as string } : {}),
      ...(tags !== undefined ? { tags: [...new Set((tags as string[]).map((t) => t.trim()).filter(Boolean))] } : {}),
    };
    const mine = await s.seal(body);
    const r = await db
      .prepare("UPDATE contacts SET role = ?, role_by = ?, hidden = ?, sealed = ? WHERE person = ? AND sealed = ?")
      .bind(role ?? row.role, role !== undefined ? "you" : row.role_by, hidden === undefined ? row.hidden : hidden ? 1 : 0, mine, person, row.sealed)
      .run();
    if (landed(r)) return (await contactOf(db, s, person))!;
  }
  throw new Error("contact busy: changed under every try");
}
