/* ── a person's own data, on request (PRIV-3) ───────────────────────
 * The privacy policy promises a copy "in a portable form" to anyone who
 * asks (components/site/privacy.tsx, "Your rights"). This gathers what
 * the site's own records hold about one address into one JSON file for
 * Julian to read and send:
 * - their lead: the record itself, its timeline and its activity log;
 * - their entry on someone else's lead, when they are a person on one
 *   (only their own line, never the other client's record);
 * - every enquiry and booking row in the Inbox sent from the address;
 * - the contract on their lead, with its signature;
 * - every gallery sent to them or opened with the address, with what
 *   they did there (picks, notes, visits), never the link or password.
 * Pictures they uploaded are named, not attached: the file stays small
 * enough to mail, and the images are in the Inbox to send alongside.
 * Copies kept elsewhere (Gmail, the Sheet, Stripe, Calendar) are
 * listed under `elsewhere`, for Julian to answer from those services.
 * Server only. Read only: nothing is written, nothing is mailed.
 * ─────────────────────────────────────────────────────────────── */
import { canonicalEmail, type Sealer } from "@/lib/seal";
import type { InboxKV as KV } from "@/lib/kv";
import { readLog } from "@/lib/leads/activity-log";
import { personKey, readLead } from "@/lib/leads/lead-store";
import type { Enquiry } from "@/lib/leads/enquiry";
import { inboxRows, readEnquiry } from "@/lib/leads/inbox-store";
import type { Lead, LeadEvent, Person } from "@/lib/leads/leads";
import { contractOf, contractsAsSecond, type Contract, type Second } from "@/lib/contracts/contract";
import { listProofs, readProof } from "@/lib/proofs/proof-store";
import { personRows, type MailDb } from "@/lib/leads/reply/store";
import type { Proof, Viewer } from "@/lib/proofs/proof-model";

/** Bumped when the file's shape changes, so an old copy can still be read. */
export const EXPORT_VERSION = 1;

/** The desk's own bookkeeping on a lead: how it is stored and sorted, nothing about the person. */
const BOOKKEEPING = ["v", "rev", "unread", "snoozeUntil", "ifNoReply"] as const;

/** A gallery as the person saw and used it: never its link, password, Lightroom name or files. */
export type GalleryCopy = {
  sentTo?: string;
  createdAt: string;
  sentAt?: string;
  closesAt?: string;
  submittedAt?: string;
  submittedBy?: string;
  deliveredAt?: string;
  firstDownloadAt?: string;
  /** Frames picked as selects, by file name where Lightroom gave one. */
  selects?: string[];
  /** Their notes on frames, by file name. */
  notes?: Record<string, string>;
  message?: string;
  paid?: { amount: number; at: string };
  /** Their own visits, under the address asked about. */
  visits?: Viewer;
};

export type SubjectExport = {
  about: string;
  version: number;
  email: string;
  generatedAt: string;
  lead: Omit<Lead, (typeof BOOKKEEPING)[number]> | null;
  /** The activity log's lines for their lead, oldest first. */
  activity: LeadEvent[];
  /** Their line on another client's lead (an art director on a shoot, say). */
  onOtherLeads: Person[];
  enquiries: Omit<Enquiry, "read">[];
  /** The second signer shows as name, role and when only. */
  contract: (Omit<Contract, "second"> & { second?: { name: string; role: string; signedAt?: string } }) | null;
  galleries: GalleryCopy[];
  /** Contracts they sign as the second signer (a model, say): their own line and signature, never the client's. */
  signedAsSecond: { contract: string; role: string; name: string; email: string; signed: Second["signed"] | null }[];
  /** The reply desk's copies of their email to hello@ and his replies to them, and their Contacts row (D1 `jg-mail`), when the desk holds any. */
  replyDesk?: Awaited<ReturnType<typeof personRows>>;
  /** Where else copies live, outside the site's own records. */
  elsewhere: string[];
  /** Records that would not open (a rotated LEADS_KEY): named, so the file never reads as complete when it is not. */
  unreadable: string[];
};

const ELSEWHERE = [
  "Email: the copy of each inquiry and any mail exchanged, in Julian's Google Workspace mailbox.",
  "Google Sheets: a row per client and booking, copied from these records.",
  "Google Calendar: an event per booked session or call.",
  "Stripe: payments, refunds and receipts, under Stripe's own records.",
];

const same = (a: string | undefined, b: string) => !!a && canonicalEmail(a) === b;

function galleryCopy(p: Proof, who: string): GalleryCopy | null {
  const visits = Object.entries(p.viewers ?? {}).find(([k]) => canonicalEmail(k) === who)?.[1];
  const theirs = same(p.email, who) || same(p.submittedBy, who) || !!visits;
  if (!theirs) return null;
  const nameOf = (id: string) => p.frames.find((f) => f.id === id)?.file ?? id;
  // Selects and notes belong to whoever sent them: only when the address sent them or the gallery is theirs.
  const own = same(p.email, who) || same(p.submittedBy, who);
  const notes = Object.fromEntries(Object.entries(p.notes ?? {}).map(([id, n]) => [nameOf(id), n]));
  return {
    // A visitor's copy never carries the gallery owner's or the submitter's address.
    ...(own && p.email ? { sentTo: p.email } : {}),
    createdAt: p.createdAt,
    ...(p.sentAt ? { sentAt: p.sentAt } : {}),
    ...(p.closesAt ? { closesAt: p.closesAt } : {}),
    ...(p.submittedAt ? { submittedAt: p.submittedAt } : {}),
    ...(own && p.submittedBy ? { submittedBy: p.submittedBy } : {}),
    ...(p.deliveredAt ? { deliveredAt: p.deliveredAt } : {}),
    ...(p.firstDownloadAt ? { firstDownloadAt: p.firstDownloadAt } : {}),
    ...(own && p.selects.length ? { selects: p.selects.map(nameOf) } : {}),
    ...(own && Object.keys(notes).length ? { notes } : {}),
    ...(own && p.message ? { message: p.message } : {}),
    ...(own && p.paid && !p.paid.failed ? { paid: { amount: p.paid.amount, at: p.paid.at } } : {}),
    ...(visits ? { visits } : {}),
  };
}

/** A read that will not open is named in `unreadable` and reads as `fallback`, so one bad record never fails the file. */
const tryOpen = async <T>(what: string, unreadable: string[], fallback: T, read: () => Promise<T>): Promise<T> => {
  try {
    return await read();
  } catch (e) {
    console.error("privacy export", what, String(e));
    unreadable.push(what);
    return fallback;
  }
};

/** Everything the site's own records hold about `email`, as of `now`. Read only. */
export async function subjectExport(kv: KV, s: Sealer, email: string, now = new Date(), mail?: MailDb): Promise<SubjectExport> {
  const who = canonicalEmail(email);
  const id = await s.id(email);
  const unreadable: string[] = [];

  const stored = await tryOpen("lead", unreadable, null, () => readLead(kv, s, id));
  const lead = stored
    ? (Object.fromEntries(Object.entries(stored).filter(([k]) => !(BOOKKEEPING as readonly string[]).includes(k))) as SubjectExport["lead"])
    : null;
  const activity = stored
    ? await tryOpen("activity log", unreadable, [], async () => (await readLog(kv, s, id)).map(({ m, ...e }) => (void m, e)))
    : [];
  const theirs = stored ? await tryOpen("contract", unreadable, null, () => contractOf(kv, s, id)) : null;
  // A second signer is someone else: their name and when they signed, never their email, IP or device.
  const contract = theirs?.second
    ? { ...theirs, second: { name: theirs.second.name, role: theirs.second.role, ...(theirs.second.signed ? { signedAt: theirs.second.signed.at } : {}) } }
    : theirs;

  const signedAsSecond = (
    await tryOpen("contracts they sign as second signer", unreadable, [], () => contractsAsSecond(kv, s, (e) => !!e && same(e, who)))
  ).map((c) => ({ contract: c.id, role: c.second!.role, name: c.second!.name, email: c.second!.email, signed: c.second!.signed ?? null }));

  const onOtherLeads: Person[] = [];
  const other = await kv.get(personKey(id));
  if (other && other !== id) {
    const host = await tryOpen("lead they are a person on", unreadable, null, () => readLead(kv, s, other));
    onOtherLeads.push(...(host?.people ?? []).filter((p) => same(p.email, who)));
  }

  const enquiries: Omit<Enquiry, "read">[] = [];
  for (const k of await inboxRows(kv, s)) {
    // A row that will not open lists with no email; it is named in `unreadable` rather than skipped silently.
    if (k.sealed) unreadable.push(`inbox row ${k.key}`);
    if (!same(k.email, who)) continue;
    const row = await tryOpen("an inbox row", unreadable, null, () => readEnquiry(kv, s, k.key));
    if (!row || !same(row.email, who)) continue;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { read, ...rest } = row;
    enquiries.push(rest);
  }
  enquiries.sort((a, b) => a.at.localeCompare(b.at));

  const galleries: GalleryCopy[] = [];
  for (const { token } of await listProofs(kv)) {
    const p = await tryOpen("a gallery", unreadable, null, () => readProof(kv, s, token));
    const copy = p && galleryCopy(p, who);
    if (copy) galleries.push(copy);
  }
  galleries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const desk = mail ? await tryOpen("the reply desk", unreadable, null, () => personRows(mail, s, id)) : null;

  return {
    about: `What juliangigola.com's own records hold for ${email.trim()}, as of ${now.toISOString().slice(0, 10)}.`,
    version: EXPORT_VERSION,
    email: email.trim(),
    generatedAt: now.toISOString(),
    lead,
    activity,
    onOtherLeads,
    enquiries,
    contract,
    galleries,
    signedAsSecond,
    ...(desk && (desk.mail.length || desk.examples.length || desk.contact) ? { replyDesk: desk } : {}),
    elsewhere: ELSEWHERE,
    unreadable: [...new Set(unreadable)],
  };
}

/** The file's name: no address in it, so a downloads folder never lists one. */
export const exportFileName = (now = new Date()) => `my-data-juliangigola-${now.toISOString().slice(0, 10)}.json`;

/** Whether the export found anything at all. */
export const isEmpty = (x: SubjectExport) => !x.lead && !x.onOtherLeads.length && !x.enquiries.length && !x.contract && !x.signedAsSecond.length && !x.galleries.length && !x.replyDesk;
