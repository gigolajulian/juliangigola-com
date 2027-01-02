import { balance, isOpen, type Invoice, type Quote } from "./invoice";
import { markSent } from "./paper";
import type { DepositAsk } from "./deposit-ask";
import { DAY_MS } from "@/lib/time-zone";
import { sessionIso } from "./shoot-day";
import { isPlaceholder } from "./source";

/* ── leads: one record per person ─────────────────────────────────
 * Every inquiry, call and booking
 * in one list, with a stage on each person, so one person who wrote,
 * then booked a call, then paid is one record.
 *
 * So beside the raw rows (`msg:`, still written first and kept as the
 * log) the INBOX namespace holds one `lead:<id>` per person, sealed with
 * LEADS_KEY (`lib/seal.ts`). Each event
 * that reaches the site (the form, a booking, a deposit in
 * trouble) is folded into it here. KV is the source of truth; the Google
 * Sheet (`lib/leads/sync/sheet-sync.ts`) is a copy of it, never the other way.
 *
 * Automatic events only move a lead forward: a second inquiry from a
 * client already Confirmed must not drop them back to Inquiry. A new
 * inquiry from someone Delivered or Lost opens them again. Julian moves
 * the rest by hand (Replied, Quoted, Shot, Invoiced, Selecting, Delivered, Lost).
 *
 * The record's summary rides sealed in KV metadata, so the list costs one
 * request. This file is pure functions; reading and writing leads lives in
 * `lib/leads/lead-store.ts`. There `recordLead` is the path for events from the
 * site, and it never throws: the raw row is already stored, and a lead that
 * failed to update must not fail the form.
 * ─────────────────────────────────────────────────────────────── */

export const STAGES = [
  "Inquiry",
  "Replied",
  "Call booked",
  "Quoted",
  "Confirmed",
  "Shot",
  "Invoiced",
  "Selecting",
  "Delivered",
  "Lost",
] as const;
export type Stage = (typeof STAGES)[number];
/** The stages of a booked job: confirmed and after, not lost. */
export const WON: readonly Stage[] = ["Confirmed", "Shot", "Invoiced", "Selecting", "Delivered"];

/** How a lead ended without a job: they said no (lost), or he did (declined). A job won is its stage, never stored here. */
export type Outcome = "lost" | "declined";
export const isOutcome = (v: unknown): v is Outcome => v === "lost" || v === "declined";
type Standing = Pick<Lead, "stage" | "outcome">;
export const outcomeOf = (l: Standing): Outcome | "won" | undefined => l.outcome ?? (WON.includes(l.stage) ? "won" : undefined);
/** The stage as the lists and counts read it: Lost once a lead has an outcome, whatever stage it stalled at. */
export const listStage = (l: Standing): Stage => (l.outcome ? "Lost" : l.stage);
/** This lead is closed: Delivered, at the old stage Lost, or ended with an outcome. Off every list of open leads. */
export const isClosed = (l: Standing) => ["Delivered", "Lost"].includes(listStage(l));

/** What happened, as it reached the site. `stage` is Julian's own move. */
export type LeadEvent = {
  at: string;
  kind:
    | "inquiry"
    | "call"
    | "booking"
    | "no-deposit"
    | "deposit-stuck"
    | "stage"
    | "snooze"
    | "mail"
    | "replied"
    | "wrote"
    | "archive"
    | "trash"
    | "proofs"
    // Julian's own hand (`lib/leads/lead-crm.ts`): added, details changed, merged, a reminder, a quote.
    | "added"
    | "edit"
    | "merge"
    | "remind"
    | "quote"
    | "invoice"
    // They said yes to the quote, by his word, note "yes" or "undone".
    | "quote-yes"
    // How it ended, note the `Outcome`, or "" when he reopened it. The stage stays where it stalled.
    | "outcome"
    // From outside or by hand: Stripe payments and refunds, a client moving or cancelling, selects sent, an invoice settled.
    | "payment"
    | "refund"
    | "reschedule"
    | "cancel"
    | "selects"
    | "invoice-paid"
    // A Gmail draft made from the desk (`app/api/leads/draft`), ref = the draft id: logged once per draft.
    | "drafted"
    // Julian marked it on the desk, ref = "no-show:<booking id>".
    | "no-show"
    // The client's first download of their finals: Delivered.
    | "download"
    // The client signed a contract online (`lib/contracts/contract.ts`), ref = "signed:<contract id>".
    | "contract"
    // A task on the lead ticked done, ref = "task:<task id>".
    | "task"
    // They typed their email on the booking page's details step and left (`app/api/book/abandon`), ref = "<event slug>|<slot>".
    | "abandoned";
  /* "proofs": they opened a proof gallery, ref = its token so each gallery is one line. */
  /* "replied" / "wrote": mail between hello@ and them in Gmail, ref = the Gmail message id (`lib/leads/sync/gmail-sync.ts`). */
  /** The raw row (`msg:` key), booking id or Stripe intent, so a retry folds in once. */
  ref?: string;
  /** Booking time, session, new stage, a mail's subject: a short line for the timeline. */
  note?: string;
  /** Kinds "payment", "refund", "selects", "invoice-paid" (negative when unmarked): dollars. */
  amount?: number;
  /** Kind "booking": the session's price and its extras when it was booked, in dollars. Unset for one from before
      2026-12-28, which is how a new gallery tells an earlier client (`lib/proofs/terms.ts`). */
  total?: number;
  /** A booking's deposit in dollars (a gift's logs no payment), or a pasted deposit link's. None on one from before 2026-12-30. */
  deposit?: number;
  /** kind "booking": the photos the session promised that day (`photoCount`), which its gallery includes. */
  photos?: number;
  /** Kind "drafted" or "replied" from the desk: the number of the paper on that mail (`lib/leads/paper.ts`). "" on a draft
      made for none, and on a sent mail that names one and carries none. Unset on mail from outside the desk. */
  paper?: string;
  /** Kind "mail": who it went to, which mail, and the booking it was about. */
  mail?: Sent;
  /** Done by Claude, not by Julian or the site: a draft Claude wrote, an inquiry's reply drafted on its own (`lib/leads/reply/inquiry.ts`) or Ask Claude's on the lead page. */
  by?: "claude";
  /** On the last line of a change Claude made through the connector (`lib/leads/claude-acts.ts`): what it changed, so
      `undo_last` can put it back. `was`/`now` are the fields before and after; `note` the words it added to the notes,
      `task` the task it added, as it added it. An undo is its own line, ref "undo:<that ref>". */
  undo?: ClaudeUndo;
};

/** A Claude change's before and after (`LeadEvent.undo`). */
export type ClaudeUndo = { was: Partial<Lead>; now: Partial<Lead>; note?: string; task?: Task };

/** The session a site inquiry reads as (`suggestFor`): the kind of shoot, the session that fits, its price in dollars
    (none: by quote). Prices come from content/site.json and content/rates.json, never his own `quote`. */
export type Suggest = { shoot: string; session?: string; price?: number };

/** A mail the site sent about this person: to them (book@), or about them to hello@. */
export type Sent = { to: "client" | "hello@"; kind: string; booking?: string };

/** `Sent.kind` of the one follow-up mail to someone who left the booking page (`lib/leads/abandon.ts`). */
export const ABANDON_MAIL = "abandon";
/** Someone who left a paid session's details step with their email typed, and the lead that came of it. Gone once they
    book, write or are written to, or Julian moves it (`SUPERSEDES`). `mailed`: when the one follow-up was claimed. */
export type Abandoned = { slug: string; slot?: string; /** Picked on the details step (`lib/booking/extras.ts`). */ extras?: string; at: string; mailed?: string };

/** Contract and model release, tracked from Confirmed on. */
export const PAPER = ["Not sent", "Sent", "Signed", "Not needed"] as const;
export type Paper = (typeof PAPER)[number];

/** A stage or paper status from outside (a request), checked against the lists. */
export const isStage = (v: unknown): v is Stage => (STAGES as readonly unknown[]).includes(v);
export const isPaper = (v: unknown): v is Paper => (PAPER as readonly unknown[]).includes(v);

/** Something on the lead that needs him, beyond its stage. "unsorted": a stranger's first email made it (`lib/leads/sync/gmail-sync.ts`); his reply or stage move sorts it. */
export type Flag = "stuck" | "no-deposit" | "unsorted";

/** A hand edit the lead desk sends to PATCH /api/leads, beside the lead's plain `id`. */
export type LeadPatch = {
  stage?: Stage;
  snoozeUntil?: string;
  /** With `snoozeUntil`: put off until then only if they do not reply. */
  ifNoReply?: boolean;
  seen?: boolean;
  archive?: boolean;
  trash?: boolean;
  notes?: string;
  remind?: { at?: string; text?: string } | null;
  details?: { name?: string; phone?: string; ig?: string; company?: string; source?: string; kind?: string };
  quote?: number | null;
  /** They said yes to the quote (true), or that is taken back. */
  quoteYes?: boolean;
  /** How it ended; null reopens it at its stage. */
  outcome?: Outcome | null;
  lostReason?: string;
  /** The shoot date set by hand ("2027-01-10", "2027-01-10T14:30", Pacific); null clears it. */
  shootOn?: string | null;
  /** Paid or collab, set by hand. */
  deal?: Deal;
  /** The plain id of another lead to fold into this one. */
  mergeFrom?: string;
  invoice?: unknown;
  licence?: { use?: string; end?: string } | null;
  /** The delivery due day and edits owed; null clears it. */
  deliver?: { due?: string; count?: number } | null;
  contract?: Paper;
  release?: Paper;
  /** An invoice settled by hand (cash, Zelle), or opened again. */
  invoicePaid?: { no: string; paid: boolean };
  /** A site deposit's Stripe dashboard link, for a lead booked before the engine set it (`recordBooking`, 2026-12-03). */
  deposit?: string;
  /** Money in with no desk invoice (Zelle, Venmo, cash, an outside invoice number), or `undo` with a logged one's ref. */
  payment?: { amount?: number; date?: string; method?: string; ref?: string; undo?: string; invoice?: string };
  /** A new quote, checked as an invoice is (`cleanQuote`); numbered Q1226 by the server. */
  quoteDoc?: unknown;
  /** An unsent quote or invoice, by its number, with a new page (`editPaper`). */
  paperEdit?: { no: string; page: unknown };
  /** An invoice canceled, restored, or its client told (`cancelInvoice`). */
  invoiceCancel?: { no: string; what: "cancel" | "restore" | "told" };
  /** A quote's number: it becomes an invoice, numbered as a new one is. */
  quoteToInvoice?: string;
  /** The whole list of people on the lead, replacing what was there. */
  people?: Person[];
  /** The shoot plan, replacing what was there; null clears it. */
  plan?: ShootPlan | null;
  /** The whole task list, replacing what was there. A task newly done writes a line to the timeline. */
  tasks?: Task[];
};

/* ── the shoot plan and tasks (from CRMO, Julian) ──────
 * The desk knew the client and the date but not the shoot. A plan holds
 * the brief, up to four of his own frames as references, the Cosmos board
 * (a link, never fetched), the shot list and the call sheet. Tasks are the
 * prep under the one next step, each with a day and who does it.
 * Both live in the full record only: the Sheet does not copy them.
 * ─────────────────────────────────────────────────────────────── */

/** One line of the shot list. */
export type Shot = { text: string; done?: boolean };
/** The call sheet: times as he types them (Pacific), the team as addresses from the lead's People. */
export type CallSheet = { call?: string; window?: string; place?: string; bring?: string; team?: string[] };
export type ShootPlan = {
  brief?: string;
  /** His own frames, as site paths (`/work/...`), four at most. */
  refs?: string[];
  /** A cosmos.so board, kept as a link. */
  cosmos?: string;
  shots?: Shot[];
  sheet?: CallSheet;
};
/** One prep item. `due` is YYYY-MM-DD, `who` a person's address on the lead (unset is Julian), `doneAt` when it was ticked. */
export type Task = { id: string; text: string; due?: string; who?: string; doneAt?: string };

/** Someone else on the same job: the art director, the producer, the stylist. Their mail lands on this lead. */
export type Person = {
  name: string;
  email: string;
  role?: string;
  phone?: string;
  /** Copied on gallery and delivery mail; unset reads as on. */ cc?: boolean;
};

export type Deal = "paid" | "collab";
export const isDeal = (v: unknown): v is Deal => v === "paid" || v === "collab";
/** A lead's deal: paid unless it says collab. */
export const dealOf = (l: { deal?: Deal }): Deal => (l.deal === "collab" ? "collab" : "paid");

/** The quote is confirmed: they said yes, the job is booked, or it is a collab, which has no quote. */
export const quoteOk = (l: Pick<Lead, "stage" | "quoteYes" | "deal">) => !!l.quoteYes || WON.includes(l.stage) || dealOf(l) === "collab";

export type Lead = {
  /** The shape this record was written in (`LEAD_VERSION`); none means version 1. */
  v?: number;
  /** Bumped by every write (`writeLead`): a desk PATCH sends the one it read, and a stale tab gets 409 instead of
      writing back an older copy over a payment, a reply or the other screen's notes (MAC audit of 8853ae1). */
  rev?: number;
  /** An email address, or `ig:@handle` / `tel:+n` for a lead added by hand without one. Check `mailable()` before mailing it. */
  email: string;
  name: string;
  stage: Stage;
  /** When the stage last changed: the late check counts from here. */
  stageAt: string;
  firstAt: string;
  lastAt: string;
  /** Form type or booking slug of the latest event that had one. */
  kind?: string;
  /** Next session or call, ISO. */
  when?: string;
  /** The shoot date Julian set by hand (`lib/leads/shoot-day.ts`), never the site's: `when` is what it booked. */
  shootOn?: string;
  /** Stripe dashboard link of a deposit paid for this person. */
  deposit?: string;
  /** Their booked session was paid for whole by a gift code (the desk reads "Paid in full by gift"). */
  paidInFull?: "gift";
  /** A client back with a new job (`moneyOfNew`): when the one before closed, and the deposit paid on it. So `deposit` is always the
      job at hand's, and the links and papers made before `at` are an earlier job's (`sameJob`). None on a first job. */
  job?: { at: string; was?: string };
  flags?: Flag[];
  snoozeUntil?: string;
  /** That snooze is a quote's "If they don't reply" day, so the lead comes back as a follow-up. */
  ifNoReply?: true;
  /** Set aside by Julian: out of every list but Archived. A new message brings it back. */
  archivedAt?: string;
  /** In the trash: out of every list but Trash, until he recovers it or empties the trash. */
  trashedAt?: string;
  /** Drive ids (`lib/leads/sync/drive-sync.ts`): the lead's folder, its 01 Consult, the crew shared drive, consult bookings filed. */
  drive?: { folder?: string; consult?: string; crew?: string; filed?: string[] };
  /** Something new since he last opened it. */
  unread: boolean;
  /** The start of their latest message, for the list row. */
  snippet?: string;
  /** Pictures they attached to it. */
  refs?: number;
  /** Left the booking page with their email typed, and nothing since: see `Abandoned`. */
  abandoned?: Abandoned;
  /** Where they first came from: the referring site, "Booking page", or what he typed. */
  source?: string;
  /** Set only on a lead the DM import created (`lib/leads/dm-import.ts`); the desk's source filter reads it. */
  dm?: "instagram" | "threads";
  /** Paid work or a collab (trade or test shoot); none means paid. Imports set it only until `dealSet`. */
  deal?: Deal;
  /** He chose `deal` by hand: no import or deal file changes it after that. */
  dealSet?: true;
  /** How it ended, when it did, and since when; `stage` is then where it stalled. A lead at stage Lost is from before this. */
  outcome?: Outcome;
  outcomeAt?: string;
  /** His own: private notes, a reminder, contact details, the quote and why it was lost. */
  notes?: string;
  remind?: { at: string; text: string };
  phone?: string;
  ig?: string;
  company?: string;
  /** Quoted price in dollars. */
  quote?: number;
  /** When he marked that they said yes to the quote; a new quote or a new price clears it. */
  quoteYes?: string;
  lostReason?: string;
  /** Paperwork for the shoot; unset reads as Not sent. */
  contract?: Paper;
  release?: Paper;
  /** Invoices made from this lead (`lib/leads/invoice.ts`), oldest first. */
  invoices?: Invoice[];
  /** Quotes made from this lead, oldest first: never in `invoices`, so they are never money owed. */
  quotes?: Quote[];
  /** Deposits he asked for by link, oldest first (`lib/leads/deposit-ask.ts`). */
  asks?: DepositAsk[];
  /** Opt-in, for commercial work: what the photos may be used for, and the day that ends (YYYY-MM-DD). */
  licence?: Licence;
  /** The finals he owes: the day they are due (YYYY-MM-DD) and how many edits. Shown on Today; galleries live in Proofs. */
  deliver?: { due?: string; count?: number };
  /** More people on the job: kept in the full record, never the list summary. */
  people?: Person[];
  plan?: ShootPlan;
  tasks?: Task[];
  /** The latest inquiry's kind of shoot, session and price as the site read them. */
  suggest?: Suggest;
  events: LeadEvent[];
};

export type Licence = { use: string; end: string };

/* ── lead versions ──────────────────────────────────────────────────
 * Every lead is written with `v: LEAD_VERSION`. A read upgrades an older
 * record step by step (`UPGRADES[n]` turns version n into n + 1), so data
 * from any earlier build still opens; nothing rewrites the store in bulk,
 * the next write keeps the new shape. A record newer than this build is
 * refused rather than rewritten without the fields it does not know.
 * ─────────────────────────────────────────────────────────────── */
export const LEAD_VERSION = 1;
const UPGRADES: Record<number, (l: Lead) => Lead> = {};

/** A stored lead in this build's shape. Throws for a record written by a newer build. */
export function upgradeLead(stored: Lead): Lead {
  // `notion` (a Bookings page id) may sit on records from before 2026-12-10: dropped here, gone on the next write.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped on purpose
  const { notion: _notion, ...kept } = stored as Lead & { notion?: string };
  let l: Lead = { ...kept, events: kept.events ?? [], unread: kept.unread ?? false };
  const from = l.v ?? 1;
  if (from > LEAD_VERSION) throw new Error(`lead version ${from} is newer than this build (${LEAD_VERSION})`);
  for (let n = from; n < LEAD_VERSION; n++) l = UPGRADES[n](l);
  return withJob({ ...l, v: LEAD_VERSION });
}

/** What the list shows, sealed into KV metadata (under its 1024-byte cap). `id` is added when listed. */
export type LeadSummary = Omit<
  Lead,
  | "events"
  | "drive"
  | "deposit"
  | "job"
  | "notes"
  | "remind"
  | "phone"
  | "ig"
  | "company"
  | "lostReason"
  | "quoteYes"
  | "outcomeAt"
  | "source"
  | "invoices"
  | "people"
  | "plan"
  | "tasks"
> & {
  paid?: true;
  id?: string;
  /** When his reminder is due, and its words, cut short. */
  due?: string;
  dueText?: string;
  /** A quote's follow-ups, from the timeline: see `quoteTrail`. */
  quiet?: QuoteTrail;
  /** The last mail either way (`lastMail`): who wrote it, when, and his subject when it was his. */
  mail?: LastMail;
};

export type LastMail = { in: boolean; at: string; note?: string };

/** The last word between them: their form or mail (`in`), or his reply. */
export function lastMail(events: LeadEvent[]): LastMail | undefined {
  const e = [...events].reverse().find((x) => x.kind === "wrote" || x.kind === "replied" || x.kind === "inquiry");
  if (!e) return undefined;
  return e.kind === "replied" ? { in: false, at: e.at, ...(e.note ? { note: e.note.slice(0, 60) } : {}) } : { in: true, at: e.at };
}

/** Events kept per lead: the timeline needs the recent ones, KV values stay small. */
export const KEEP = 50;

/** The KV prefix every lead's key starts with. */
export const LEAD_PREFIX = "lead:";
/** A lead's KV key: its id (an HMAC of the address, `lib/seal.ts`), never the address. */
export const leadStoreKey = (id: string) => `${LEAD_PREFIX}${id}`;
/** The id in a lead's KV key, `leadStoreKey` undone. */
export const leadIdOf = (key: string) => key.slice(LEAD_PREFIX.length);

export const rank = (s: Stage) => STAGES.indexOf(s);

/** The stage an automatic event asks for, or none. */
const asks: Partial<Record<LeadEvent["kind"], Stage>> = {
  inquiry: "Inquiry",
  call: "Call booked",
  booking: "Confirmed",
  download: "Delivered",
};

/** Whether an event opens a new job on a lead standing at `was`: closed, then an inquiry, or his own move to a stage before Confirmed.
    A message while a job is on, a step back from Confirmed or Shot, and Reopen are the same job. */
export const opensJob = (was: Partial<Standing>, kind: LeadEvent["kind"], to?: Stage): boolean =>
  !!was.stage &&
  isClosed({ stage: was.stage, outcome: was.outcome }) &&
  (kind === "inquiry" || (kind === "stage" && !!to && rank(to) < rank("Confirmed")));

/** Where a log leaves its lead: the stage, the one before it when that is the old Lost, and how it ended. Each is undefined when the log does not say. */
export function replay(log: LeadEvent[]): { at?: Stage; before?: Stage; outcome?: Outcome } {
  let at: Stage | undefined;
  let before: Stage | undefined;
  let outcome: Outcome | undefined;
  for (const e of log) {
    if (e.kind === "outcome") outcome = isOutcome(e.note) ? e.note : undefined;
    const want = e.kind === "stage" && isStage(e.note) ? e.note : e.kind === "replied" && at === "Inquiry" ? "Replied" : asks[e.kind];
    if (!want) continue;
    // His own move goes anywhere; what the site logs only moves a lead forward, or opens a closed one (`applyLeadEvent`).
    if (e.kind !== "stage" && at && rank(want) <= rank(outcome ? "Lost" : at) && !(want === "Inquiry" && isClosed({ stage: at, outcome }))) continue;
    if (e.kind === "stage" || want === "Inquiry") outcome = undefined;
    if (want === "Lost" && at !== "Lost") before = at;
    at = want;
  }
  return { at, before: at === "Lost" ? before : undefined, outcome };
}

/** Where a lead at the old stage Lost stood before it. */
export const stalledAt = (log: LeadEvent[]): Stage | undefined => replay(log).before;

/** The log without the moves Claude took back, nor the lines that took them back: they opened and closed nothing. */
function stoodBy(all: LeadEvent[]): LeadEvent[] {
  const undone = new Set(all.flatMap((e) => (e.ref?.startsWith("undo:") ? [e.ref.slice(5), e.ref] : [])));
  return all.filter((e) => !((e.kind === "stage" || e.kind === "outcome") && e.ref && undone.has(e.ref)));
}
/** What opened the job at hand on a lead that had closed, or none: its first job, or a log that does not say. `booking`: a session booked on the site counts too; it moves no stage, but its money is a new job's. */
export function jobStart(all: LeadEvent[], booking = false): LeadEvent | undefined {
  const log = stoodBy(all);
  return log.findLast((e, i) => {
    if (!(e.kind === "inquiry" || e.kind === "stage" || (booking && e.kind === "booking"))) return false;
    return opensMoney(standing(log.slice(0, i)), e.kind, isStage(e.note) ? e.note : undefined);
  });
}
const standing = (log: LeadEvent[]): Partial<Standing> => {
  const { at, outcome } = replay(log);
  return { stage: at, outcome };
};
/** `opensJob`, or a session booked on a closed lead. */
const opensMoney = (was: Partial<Standing>, kind: LeadEvent["kind"], to?: Stage) =>
  opensJob(was, kind, to) || (kind === "booking" && !!was.stage && isClosed({ stage: was.stage, outcome: was.outcome }));

/** What a new job changes on the lead. It counts from `closed`, when the one before closed: a deposit or a quote can come before the
    line that opens it. A deposit paid for the one before goes with that one. One paid since stays, as does one whose session comes after it. */
function moneyOfNew(l: Lead, closed: string, all: LeadEvent[] = l.events): Pick<Lead, "job" | "deposit" | "paidInFull"> {
  // Marked already, by a session booked before they wrote: what it decided stands, its lines may have dropped off the log since.
  if (l.job?.at === closed) return { job: l.job };
  const from = Date.parse(closed);
  const last = all.findLast((e) => e.kind === "booking" || e.kind === "call");
  const ours =
    all.some((e) => Date.parse(e.at) >= from && (e.deposit !== undefined || (e.kind === "payment" && !!e.ref && !!l.deposit?.endsWith(e.ref)))) ||
    (last?.kind === "booking" && !!l.when && Date.parse(l.when) > from);
  // This job's link took the place of the one before's: that one is still known by its payment's ref, which its link ends with.
  const links = (l.asks ?? []).flatMap((a) => a.refs ?? [a.ref]);
  const before = () => all.findLast((e) => e.kind === "payment" && e.note === "Deposit" && !links.includes(e.ref) && Date.parse(e.at) < from && !(e.ref && l.deposit?.endsWith(e.ref)))?.ref;
  const was = ours ? (l.job?.was ?? before()) : (l.deposit ?? l.job?.was);
  return { job: { at: closed, ...(was ? { was } : {}) }, ...(ours ? {} : { deposit: undefined, paidInFull: undefined }) };
}
/** When a closed lead closed: a delivered job marked lost later closed when it was delivered. */
const closedAt = (l: Lead) => (isClosed({ stage: l.stage }) ? l.stageAt : (l.outcomeAt ?? l.stageAt));

/** The lead with its job marked, for one whose job opened before `job` was kept. `all`: its whole log, when the caller has it. */
export function withJob(l: Lead, all: LeadEvent[] = l.events): Lead {
  const opened = jobStart(all, true);
  if (!opened) return l;
  // Back from the line that opened it, to the one that closed the job before.
  const log = stoodBy(all);
  let i = log.indexOf(opened) - 1;
  while (i > 0 && opensMoney(standing(log.slice(0, i)), "booking")) i--;
  const { at } = log[i];
  return at > (l.job?.at ?? "") ? { ...l, ...moneyOfNew(l, at, all) } : l;
}

export type Change = {
  event: LeadEvent;
  name?: string;
  kind?: string;
  /** A kind only for a lead that has none (the free call's questions). */
  kindIfNone?: string;
  when?: string;
  deposit?: string;
  /** A booking a gift code paid for whole. */
  paidInFull?: "gift";
  /** A booked session's fixed price (`SESSIONS[slug].from`): the lead's quote, while it has none of his own (an earlier booking's gives way). */
  quote?: number;
  flag?: Flag;
  /** Kind "payment": the deposit ask it pays (`lib/leads/deposit-ask.ts`), by id. */
  ask?: string;
  /** Julian's own stage move (kind "stage"): any direction. */
  stage?: Stage;
  /** Kind "outcome": how it ended; none reopens it. */
  outcome?: Outcome;
  /** Kind "snooze": ISO time, or "" to wake it. */
  snoozeUntil?: string;
  ifNoReply?: true;
  /** Kind "archive" / "trash": in (true) or back out (false). */
  on?: boolean;
  /** An inquiry's message and how many pictures came with it. */
  snippet?: string;
  refs?: number;
  /** Where they came from; only the first one sticks. */
  source?: string;
  /** The company they wrote from (the brand inquiry); only the first one sticks, and never over what he typed. */
  company?: string;
  /** An inquiry's brief as a plan (`lib/leads/shoot-brief.ts`): only while the lead has none, never over his. */
  plan?: ShootPlan;
  /** An inquiry's kind of shoot and suggested session: the latest inquiry's replaces the last. */
  suggest?: Suggest;
  /** Kind "abandoned": the session (event slug) and the time they had picked, and the number they typed. */
  abandoned?: { slug: string; slot?: string; extras?: string };
  phone?: string;
  /** Kind "payment" from a Stripe payment that is not a deposit: settle a matching invoice. `invoiceNo` from the payment, when it names one. */
  settles?: boolean;
  invoiceNo?: string;
  /** Kind "replied" from outside the desk: the sent mail's subject and attachment names, for the paper it carries. The desk's
      own mail says it in `event.paper`. */
  mailed?: string;
  /** Imported from before (`lib/leads/sync/stripe-import.ts`): a line on the log, never news, never out of Archived. */
  past?: boolean;
};

/** Events that end "left the booking": they booked, wrote or paid, or Julian answered or moved it. */
const SUPERSEDES: LeadEvent["kind"][] = ["inquiry", "call", "booking", "deposit-stuck", "no-deposit", "payment", "wrote", "replied", "stage", "outcome"];

/** One event folded into a lead. Returns the lead unchanged when the event
    was already folded in (a webhook retry carries the same ref). */
export function applyLeadEvent(lead: Lead | null, email: string, c: Change): Lead {
  const { event } = c;
  if (lead && event.ref && lead.events.some((e) => e.kind === event.kind && e.ref === event.ref)) {
    // The Gmail sync read the desk's mail first: the paper it carried is still marked, by its number.
    const was = lead.events.find((e) => e.kind === event.kind && e.ref === event.ref)!.paper;
    const marked = event.kind === "replied" && event.paper && (was === undefined || was === event.paper) ? markSent(lead, { no: event.paper }, event.at, event.ref) : lead;
    return marked === lead ? lead : tidy(marked);
  }

  const base: Lead = lead ?? {
    email: email.trim().toLowerCase(),
    name: c.name || email,
    stage: "Inquiry",
    stageAt: event.at,
    firstAt: event.at,
    lastAt: event.at,
    unread: true,
    events: [],
  };
  const next: Lead = { ...base, events: [...base.events, event].slice(-KEEP) };
  if (SUPERSEDES.includes(event.kind)) next.abandoned = undefined;
  // Before the returns for a mail line: the sorter's suggestion rides on one (`lib/leads/enquiry-action.ts`).
  if (c.suggest) next.suggest = c.suggest;

  // They left the booking page with their email typed: not news. A new person gets a lead marked `abandoned`; a lead that
  // is marked takes the newer leave; any other lead gets the line and nothing else (not unread, not out of Archived).
  if (event.kind === "abandoned" && c.abandoned) {
    if (!lead) {
      Object.assign(next, { abandoned: { ...c.abandoned, at: event.at } });
      if (c.kind) next.kind = c.kind;
      if (c.source) next.source = c.source.slice(0, 40);
      if (c.phone) next.phone = c.phone;
    } else if (lead.abandoned) {
      next.abandoned = { ...c.abandoned, at: event.at, ...(lead.abandoned.mailed ? { mailed: lead.abandoned.mailed } : {}) };
    }
    return tidy(next);
  }
  // The one follow-up mail claims itself: only a lead still marked and not yet mailed takes it, so it goes out once.
  if (event.kind === "mail" && event.mail?.kind === ABANDON_MAIL && lead) {
    if (!lead.abandoned || lead.abandoned.mailed) return lead;
    next.abandoned = { ...lead.abandoned, mailed: event.at };
    return tidy(next);
  }

  // He answered it or filed it: an email lead is sorted.
  if (event.kind === "stage" || event.kind === "replied" || event.kind === "outcome") next.flags = next.flags?.filter((f) => f !== "unsorted");
  if (event.kind === "outcome") {
    Object.assign(next, { outcome: c.outcome, outcomeAt: c.outcome && event.at });
    // Over: no deposit to ask for, as on a move to Lost.
    if (c.outcome) next.flags = next.flags?.filter((f) => f !== "no-deposit");
    return tidy(next);
  }
  if (event.kind === "stage" && c.stage) {
    // A closed lead he moves is open again, as one moved off Lost is.
    Object.assign(next, { outcome: undefined, outcomeAt: undefined });
    // A new job: the date and the yes were the last one's.
    if (opensJob(base, "stage", c.stage)) Object.assign(next, moneyOfNew(base, closedAt(base)), { shootOn: undefined, quoteYes: undefined });
    if (c.stage !== next.stage) Object.assign(next, { stage: c.stage, stageAt: event.at });
    // A stage he set clears what it answers.
    if (c.stage !== "Confirmed") next.flags = next.flags?.filter((f) => f !== "no-deposit");
    return tidy(next);
  }
  // A pay link's money (`lib/leads/deposit-ask.ts`), kept on the ask itself: the lead's log keeps only its last events.
  // Before the `past` return, so a Stripe import that logs it first marks it paid too.
  const asked = c.ask && (event.kind === "payment" || event.kind === "refund") ? next.asks?.find((a) => a.id === c.ask) : undefined;
  if (asked && event.kind === "refund") {
    next.asks = next.asks!.map((a) => (a === asked ? { ...a, refunded: Math.round(((a.refunded ?? 0) + (event.amount ?? 0)) * 100) / 100 } : a));
  } else if (asked) {
    // Every payment adds to `got` (a link paid twice, then one refunded, still counts once); the first sets paidAt and the stage.
    const first = !asked.paidAt;
    const got = Math.round(((first ? 0 : (asked.got ?? asked.amount)) + (event.amount ?? asked.amount)) * 100) / 100;
    const refs = [...(asked.refs ?? (asked.ref ? [asked.ref] : [])), ...(event.ref ? [event.ref] : [])];
    next.asks = next.asks!.map((a) => (a === asked ? { ...a, got, refs, ...(first ? { paidAt: event.at, ref: event.ref } : {}) } : a));
    if (first) {
      next.flags = next.flags?.filter((f) => f !== "no-deposit");
      if (!next.outcome && rank(next.stage) < rank("Confirmed")) Object.assign(next, { stage: "Confirmed", stageAt: event.at });
    }
  }
  // A mail the site sent is a line on the timeline, not news.
  if (event.kind === "mail" || event.kind === "no-show" || c.past) return tidy(next);
  // His own draft is a line too: nothing arrived. A draft to someone new starts their lead read.
  if (event.kind === "drafted") {
    if (!lead) next.unread = false;
    return tidy(next);
  }
  // Opening proofs is a line too. The name they typed fills a lead that only had the address.
  if (event.kind === "proofs") {
    if (c.name && next.name.toLowerCase() === next.email) next.name = c.name;
    if (!lead) next.unread = false;
    return tidy(next);
  }
  // His own reply from Gmail answers the inquiry: Replied, and off Needs me.
  if (event.kind === "replied") {
    if (next.stage === "Inquiry" && !next.outcome) Object.assign(next, { stage: "Replied", stageAt: event.at });
    // A deposit link went out: the sent mail's subject is what the ask is for, as the desk and Claude draft it.
    // In a thread Gmail puts "Re:" on it; a mail older than the link is not it.
    const subject = event.note?.replace(/^\s*((re|fwd?):\s*)+/i, "");
    const out = (a: DepositAsk) => !a.sentAt && !a.paidAt && a.for === subject && event.at >= a.at;
    if (next.asks?.some(out)) next.asks = next.asks.map((a) => (out(a) ? { ...a, sentAt: event.at } : a));
    // The paper on it is sent: by its number from the desk, by its words from anywhere else.
    const by = event.paper !== undefined ? { no: event.paper } : c.mailed ? { words: c.mailed } : null;
    return tidy({ ...(by ? markSent(next, by, event.at, event.ref) : next), unread: false });
  }
  if (event.kind === "snooze") {
    next.snoozeUntil = c.snoozeUntil || undefined;
    next.ifNoReply = (c.snoozeUntil && c.ifNoReply) || undefined;
    // Unsnoozed by hand: back under Needs me.
    if (!c.snoozeUntil) next.unread = true;
    return tidy(next);
  }

  // A payment that is not a deposit goes on the invoice it names, whatever the amount (part of it, or all), or on the one
  // unpaid invoice of exactly that balance. It is a row on that invoice: paid once the rows bring the balance to nothing.
  if (event.kind === "payment" && c.settles && event.amount && next.invoices?.length) {
    const open = next.invoices.filter(isOpen);
    const same = open.filter((v) => Math.abs(balance(v) - event.amount!) < 0.005);
    const hit = (c.invoiceNo && open.find((v) => v.no === c.invoiceNo)) || (same.length === 1 ? same[0] : undefined);
    const row = { at: event.at, amount: event.amount, how: "Stripe", ref: event.ref ?? `stripe:${event.at}` };
    if (hit)
      next.invoices = next.invoices.map((v) => (v === hit ? { ...v, payments: [...(v.payments ?? []), row], unpaid: undefined } : v));
  }
  // A deposit he asked for by link: paid, and the job is booked, unless he ended it or it is already past Confirmed.
  // A cancelled session is no longer booked.
  if (event.kind === "cancel") Object.assign(next, { when: undefined, paidInFull: undefined });
  // His own shoot date goes with a booking on the site, its cancel (a call's is not one), and the inquiry of a new job.
  const ofCall = event.kind === "cancel" && base.events.some((e) => e.kind === "call" && e.ref && event.ref === `cancel:${e.ref}`);
  if (event.kind === "booking" || (event.kind === "cancel" && !ofCall) || opensJob(base, event.kind)) next.shootOn = undefined;
  if (opensMoney(base, event.kind)) Object.assign(next, moneyOfNew(base, closedAt(base)));
  if (event.kind === "archive") {
    next.archivedAt = c.on ? event.at : undefined;
    return tidy(next);
  }
  if (event.kind === "trash") {
    next.trashedAt = c.on ? event.at : undefined;
    return tidy(next);
  }

  // Something arrived from outside: it is news, and out of Archived. The
  // trash keeps it: what he threw out (spam, mostly) stays there.
  Object.assign(next, { lastAt: event.at, unread: true, snoozeUntil: undefined, ifNoReply: undefined, archivedAt: undefined });
  if (c.name && (!lead || next.name.toLowerCase() === next.email)) next.name = c.name;
  if (c.kind) next.kind = c.kind;
  if (c.kindIfNone && (!next.kind || next.kind === "consultation")) next.kind = c.kindIfNone;
  if (c.when) next.when = c.when;
  if (c.deposit) next.deposit = c.deposit;
  // Each booking says whether a gift paid for it whole, so an earlier gift booking never labels a later card one.
  if (event.kind === "booking") next.paidInFull = c.paidInFull;
  // A returning client: the quote an earlier booking brought is not his own, so the new booking's takes its place.
  const booked = lead?.events.some((e) => e.kind === "booking" && e.total !== undefined && e.total === next.quote);
  if (c.quote !== undefined && (next.quote === undefined || booked)) next.quote = c.quote;
  if (c.flag && !next.flags?.includes(c.flag)) next.flags = [...(next.flags ?? []), c.flag];
  if (c.snippet !== undefined) Object.assign(next, { snippet: c.snippet.replace(/\s+/g, " ").trim().slice(0, 140), refs: c.refs });
  if (c.source && (!next.source || isPlaceholder(next.source))) next.source = c.source.slice(0, 40);
  if (c.company && !next.company) next.company = c.company.slice(0, 80);
  if (c.plan && !next.plan) next.plan = c.plan;

  const want = asks[event.kind];
  if (want && (rank(want) > rank(listStage(next)) || (want === "Inquiry" && isClosed(next)) || !lead)) {
    // A closed client asking again is a new job: the yes, and the no, were to the last one.
    if (want === "Inquiry") Object.assign(next, { quoteYes: undefined, outcome: undefined, outcomeAt: undefined });
    Object.assign(next, { stage: want, stageAt: event.at });
  }
  return tidy(next);
}

/** A copy of the lead without its empty optional fields, so the stored record never carries them. */
const tidy = (l: Lead): Lead => {
  const out = { ...l };
  if (!out.flags?.length) delete out.flags;
  if (!out.snoozeUntil) delete out.snoozeUntil;
  if (!out.ifNoReply) delete out.ifNoReply;
  if (!out.archivedAt) delete out.archivedAt;
  if (!out.trashedAt) delete out.trashedAt;
  if (!out.abandoned) delete out.abandoned;
  if (!out.snippet) delete out.snippet;
  if (!out.refs) delete out.refs;
  if (!out.when) delete out.when;
  if (!out.shootOn) delete out.shootOn;
  if (!out.quoteYes) delete out.quoteYes;
  if (!out.outcome) delete out.outcome;
  if (!out.outcomeAt) delete out.outcomeAt;
  return out;
};

/** Julian: "yes, empty trash after 30 days". Days a lead keeps in the trash. */
export const TRASH_DAYS = 30;
/** Whole days before a trashed lead is deleted for good; 0 or less means due. */
export const trashDaysLeft = (trashedAt: string, now: number) => Math.ceil((Date.parse(trashedAt) + TRASH_DAYS * DAY_MS - now) / DAY_MS);

/** Hours Julian promises to answer in; the site says "within a day". */
export const REPLY_HOURS = 24;
/** Days of silence after a quote before each nudge: a check-in, something useful, a polite close. */
export const NUDGE_DAYS = [3, 7, 14];
export const NUDGES = ["Nudge 1", "Nudge 2", "Last nudge"] as const;
/** Quiet days after the last nudge before Today asks him to reach them himself (text, call or DM).
    Julian: "nudge me to hit them up". The lead stays open until he moves it; nothing is marked lost for him. */
export const LOST_DAYS = 7;
export const HIT_UP = "Hit them up";

/** Since when a quote has been waiting, and the nudges he has sent since. */
export type QuoteTrail = { from: string; n: number; last?: string };

/** Counted from the timeline, not stored: silence starts at the quote or at their latest mail,
    and his mails a day or more after that are nudges (sooner is the quote itself, or his answer). */
export function quoteTrail(l: Pick<Lead, "stage" | "outcome" | "stageAt" | "events">): QuoteTrail | undefined {
  if (listStage(l) !== "Quoted") return undefined;
  const at = (e: LeadEvent) => Date.parse(e.at);
  const wrote = Math.max(0, ...l.events.filter((e) => e.kind === "wrote").map(at));
  const from = Math.max(Date.parse(l.stageAt), wrote);
  const sent = l.events
    .filter((e) => e.kind === "replied" && at(e) >= from + DAY_MS)
    .map(at)
    .sort((a, b) => a - b);
  return {
    from: new Date(from).toISOString(),
    n: sent.length,
    ...(sent.length ? { last: new Date(sent[sent.length - 1]).toISOString() } : {}),
  };
}

type Quoted = Pick<Lead, "stage" | "outcome" | "stageAt" | "snoozeUntil" | "abandoned"> & { events?: LeadEvent[]; quiet?: QuoteTrail };

/** The follow-up a quote is due, or null: three nudges at 3, 7 and 14 days, then "Hit them up" himself. */
export function quoteNudge(l: Quoted, now: number): (typeof NUDGES)[number] | typeof HIT_UP | null {
  if (listStage(l) !== "Quoted" || (l.snoozeUntil && Date.parse(l.snoozeUntil) > now)) return null;
  const t = (l.events ? quoteTrail({ stage: l.stage, stageAt: l.stageAt, events: l.events }) : l.quiet) ?? { from: l.stageAt, n: 0 };
  const last = t.last ? Date.parse(t.last) : 0;
  if (t.n >= NUDGES.length) return now > last + LOST_DAYS * DAY_MS ? HIT_UP : null;
  // Three days between nudges at least, so a late first one does not bring the second straight after.
  return now > Math.max(Date.parse(t.from) + NUDGE_DAYS[t.n] * DAY_MS, last + 3 * DAY_MS) ? NUDGES[t.n] : null;
}

/** One mark on a quote's follow-up cadence: what happened (`done`), what is due now, what comes later. */
export type CadenceMark = { label: string; at: string; state: "done" | "due" | "later" };

/** A quote's cadence to draw on the lead: since when it has been quiet, the nudges sent, then each one
    still to come on its day, ending with "Hit them up" himself. Resets when they write (`quoteTrail`). */
export function cadenceOf(l: Pick<Lead, "stage" | "outcome" | "stageAt" | "events">, now: number): CadenceMark[] | null {
  const t = quoteTrail(l);
  if (!t) return null;
  const iso = (ms: number) => new Date(ms).toISOString();
  const from = Date.parse(t.from);
  const wrote = from > Date.parse(l.stageAt);
  const marks: CadenceMark[] = [{ label: wrote ? "They wrote" : "Quote sent", at: t.from, state: "done" }];
  const sent = l.events.filter((e) => e.kind === "replied" && Date.parse(e.at) >= from + DAY_MS).sort((a, b) => a.at.localeCompare(b.at));
  sent.slice(0, NUDGES.length).forEach((e, i) => marks.push({ label: NUDGES[i], at: e.at, state: "done" }));
  let last = sent.length ? Date.parse(sent[sent.length - 1].at) : 0;
  const n = Math.min(sent.length, NUDGES.length);
  for (let i = n; i <= NUDGES.length; i++) {
    const at = i < NUDGES.length ? Math.max(from + NUDGE_DAYS[i] * DAY_MS, last + 3 * DAY_MS) : last + LOST_DAYS * DAY_MS;
    marks.push({ label: i < NUDGES.length ? NUDGES[i] : HIT_UP, at: iso(at), state: at <= now && i === n ? "due" : "later" });
    last = at;
  }
  return marks;
}

/** Days before a licence ends that the lead comes back to Your move. */
export const LICENCE_DAYS = 60;
/** Whether a licence is ending within LICENCE_DAYS (or has ended): time to offer a renewal. Archived leads count, trashed ones never. */
export const renewDue = (l: Pick<Lead, "licence" | "trashedAt">, now: number) =>
  !!l.licence && !l.trashedAt && Date.parse(`${l.licence.end}T12:00:00Z`) - LICENCE_DAYS * DAY_MS <= now;

/** Whether a lead has waited past what was promised. Snoozed leads never are. */
export function isLate(l: Quoted, now: number, replyHours = REPLY_HOURS): boolean {
  if (l.snoozeUntil && Date.parse(l.snoozeUntil) > now) return false;
  // Someone who left the booking page wrote nothing: no reply is owed.
  if (listStage(l) === "Inquiry") return !l.abandoned && now - Date.parse(l.stageAt) > replyHours * 3600e3;
  return quoteNudge(l, now) !== null;
}

/** How many days a lead may sit in a stage before the board shows it in the accent color (Bookings mock, 2026-12-02). */
export const STAGE_DAYS: Partial<Record<Stage, number>> = {
  Inquiry: 1,
  Replied: 5,
  "Call booked": 7,
  Quoted: 5,
  Shot: 7,
  Invoiced: 14,
  Selecting: 14,
};
/** Whole days since the lead reached its stage. */
export const daysInStage = (l: Pick<Lead, "stageAt">, now: number) => Math.max(0, Math.floor((now - Date.parse(l.stageAt)) / DAY_MS));
/** Past its stage's STAGE_DAYS. */
export const overStage = (l: Pick<Lead, "stage" | "stageAt">, now: number) =>
  STAGE_DAYS[l.stage] !== undefined && daysInStage(l, now) > STAGE_DAYS[l.stage]!;
/** A Replied or Selecting lead gone quiet past its STAGE_DAYS: the other stages have their own rules (isLate, quoteNudge, myMove). */
export function quietStep(l: Pick<Lead, "stage" | "outcome" | "stageAt" | "snoozeUntil">, now: number): string | null {
  if (l.snoozeUntil && Date.parse(l.snoozeUntil) > now) return null;
  if (l.outcome || !overStage(l, now)) return null;
  return l.stage === "Replied" ? "Follow up" : l.stage === "Selecting" ? "Ask for their picks" : null;
}

/** The step that is Julian's with no reminder needed, or null: the invoice after a shoot, proofs after the invoice, a quote owed after the call. */
export function myMove(l: Pick<Lead, "stage" | "outcome" | "when">, now: number): string | null {
  if (l.outcome) return null;
  if (l.stage === "Shot") return "Send invoice";
  if (l.stage === "Invoiced") return "Send proofs";
  if (l.stage === "Call booked" && (!l.when || Date.parse(l.when) <= now)) return "Send the quote";
  return null;
}

/** How close the shoot has to be before unsigned paperwork needs him. */
export const PAPER_DAYS = 7;

/** The paper to chase: Confirmed, the shoot within a week, and it is not Signed or Not needed. */
export function paperDue(l: Pick<Lead, "stage" | "outcome" | "when" | "shootOn" | "contract" | "release">, now: number): "contract" | "release" | null {
  const shoot = sessionIso(l);
  if (listStage(l) !== "Confirmed" || !shoot) return null;
  const left = Date.parse(shoot) - now;
  if (!(left >= 0 && left <= PAPER_DAYS * DAY_MS)) return null;
  const open = (p?: Paper) => p !== "Signed" && p !== "Not needed";
  return open(l.contract) ? "contract" : open(l.release) ? "release" : null;
}

// Name and email capped: KV metadata holds 1024 bytes, and the sealed summary
// grows by a third, so one long name must not cost the whole lead.
/* eslint-disable @typescript-eslint/no-unused-vars -- the named fields are dropped from the summary */
export const leadSummary = ({
  events,
  drive,
  deposit,
  job,
  notes,
  remind,
  phone,
  ig,
  company,
  lostReason,
  quoteYes,
  outcomeAt,
  source,
  invoices,
  quotes,
  people,
  plan,
  tasks,
  ...rest
}: Lead): LeadSummary => ({
  ...rest,
  ...(rest.stage === "Quoted" ? { quiet: quoteTrail({ ...rest, events }) } : {}),
  ...(lastMail(events) ? { mail: lastMail(events) } : {}),
  ...(remind ? { due: remind.at, dueText: remind.text.slice(0, 40) } : {}),
  name: rest.name?.slice(0, 80),
  email: rest.email.slice(0, 120),
  ...(rest.snippet ? { snippet: rest.snippet.slice(0, 90) } : {}),
  ...(rest.licence ? { licence: { use: rest.licence.use.slice(0, 40), end: rest.licence.end } } : {}),
  ...(deposit ? { paid: true as const } : {}),
});
/* eslint-enable @typescript-eslint/no-unused-vars */

/* ── the Inbox, backfilled ────────────────────────────────────────
 * The old admin inbox, folded into the leads.
 * The `msg:` rows from before the desk, folded into leads at
 * their own times. Nothing is mailed, no row deleted.
 * ─────────────────────────────────────────────────────────────── */

/** One Inbox row as its KV key plus the summary its metadata carries. */
export type InboxRow = { key: string; at: string; type: string; name: string; email: string; read: boolean; detail?: string };

/** What an old row was: the form, a call, a booking, or a deposit gone wrong. */
export function rowEvent(r: InboxRow): Change {
  const booked = r.type === "booking";
  const kind: LeadEvent["kind"] = !booked
    ? "inquiry"
    : r.detail?.startsWith("Deposit paid, not booked")
      ? "deposit-stuck"
      : /\bcall\b/i.test(r.detail ?? "")
        ? "call"
        : "booking";
  return { event: { at: r.at, kind, ref: r.key, note: booked ? r.detail : r.type }, name: r.name, ...(booked ? {} : { kind: r.type }) };
}

const ARRIVED: LeadEvent["kind"][] = ["inquiry", "call", "booking", "deposit-stuck"];

/**
 * A person's old rows folded into their lead, or null when every row is
 * already there (run twice, changes nothing). Already there: the same row
 * (`ref`), or something that arrived within two minutes of it, which is
 * the same booking recorded live under its booking id.
 * A new lead is built in time order and is unread only if a row was;
 * one whose rows were all read, still at Inquiry, lands at Replied.
 * An existing lead only gains the events and an earlier First seen: its
 * stage, snooze and unread are Julian's and stay.
 */
export function backfillLead(lead: Lead | null, email: string, rows: InboxRow[]): Lead | null {
  const sorted = [...rows].sort((a, b) => a.at.localeCompare(b.at));
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) < 120e3;
  const add = sorted
    .map(rowEvent)
    .filter(({ event }) => !lead?.events.some((x) => x.ref === event.ref || (ARRIVED.includes(x.kind) && near(x.at, event.at))));
  if (!add.length) return null;
  if (!lead) {
    let built: Lead | null = null;
    for (const c of add) built = applyLeadEvent(built, email, c);
    const unread = sorted.some((r) => !r.read);
    // Julian: "import read ones as replied". All read means he dealt with it.
    return { ...built!, unread, ...(!unread && built!.stage === "Inquiry" ? { stage: "Replied" as const } : {}) };
  }
  const events = [...lead.events, ...add.map((c) => c.event)].sort((a, b) => a.at.localeCompare(b.at)).slice(-KEEP);
  return { ...lead, events, firstAt: add[0].event.at < lead.firstAt ? add[0].event.at : lead.firstAt };
}

/** A reminder's "What for", and every step line: fits two lines of a row at 390px. */
export const REMIND_MAX = 28;

/** How a payment logged by hand came in (`payment` on a patch). */
export const PAY_METHODS = ["Stripe", "Zelle", "Venmo", "Cash", "Check", "Other"] as const;
/** A payment logged by hand is ref'd `hand:<id>`; its undo is ref'd `undo:hand:<id>`. */
export const HAND_PAY = "hand:";

/** Payments logged by hand on this lead and still standing (not undone), newest first. */
export function handPayments(events: LeadEvent[]): LeadEvent[] {
  const undone = new Set(events.filter((e) => e.ref?.startsWith(`undo:${HAND_PAY}`)).map((e) => e.ref!.slice(5)));
  return events.filter((e) => e.kind === "payment" && e.ref?.startsWith(HAND_PAY) && !undone.has(e.ref)).reverse();
}

/** The row's one-word tag for the type of shoot; the full kind stays on the lead. */
const TAGS: [RegExp, string][] = [
  [/music|spotify|apple|album|single|artist|band|record|cover art/, "Music"],
  [/digital|polaroid|comp card|agency|model test/, "Digitals"],
  [/headshot/, "Headshots"],
  [/portrait/, "Portraits"],
  [/wedding|engagement|elopement/, "Wedding"],
  [/editorial|magazine/, "Editorial"],
  [/brand|product|campaign|commercial|lookbook/, "Brand"],
  [/event/, "Event"],
];
/** A suggestion as the lead shows it: "Headshots, $400", "Weddings, by quote", or just the kind of shoot. */
export const suggestLine = (s: Suggest) => (s.session ? `${s.session}, ${s.price ? `$${s.price}` : "by quote"}` : s.shoot);

export function shootTag(kind?: string): string | undefined {
  const k = kind?.toLowerCase().trim();
  if (!k) return undefined;
  const hit = TAGS.find(([re]) => re.test(k));
  if (hit) return hit[1];
  const w = k.split(/[\s,/-]+/)[0];
  return w.charAt(0).toUpperCase() + w.slice(1, 12);
}

/** A task with the lead it sits on, as `GET ?tasks` lists them. */
export type TaskRow = Task & { lead: string; name: string };
/** Days ahead a task counts as due on Today. */
export const TASK_DAYS = 7;
/** Open tasks due within TASK_DAYS of `today` (YYYY-MM-DD, Pacific), late ones included, soonest first. */
export function dueTasks<T extends Task>(tasks: T[], today: string): (T & { late: boolean })[] {
  const end = new Date(Date.parse(`${today}T12:00:00Z`) + TASK_DAYS * DAY_MS).toISOString().slice(0, 10);
  return tasks
    .filter((t) => !t.doneAt && t.due && t.due <= end)
    .map((t) => ({ ...t, late: t.due! < today }))
    .sort((a, b) => a.due!.localeCompare(b.due!));
}
