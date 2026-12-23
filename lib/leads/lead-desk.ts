/**
 * The lead desk's non-UI half (components/leads/desk.tsx and its
 * screens): the desk fetch, the list filters and the
 * small formatters. Browser only: the fetch reads the key from localStorage.
 */
import { adminCall } from "@/lib/admin/admin-call";
import { DAY_MS, TZ, WEEK_MS } from "@/lib/time-zone";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import { datesOf, sessionIso } from "@/lib/leads/shoot-day";
import {
  isClosed,
  isLate,
  isStage,
  lastMail,
  listStage,
  myMove,
  paperDue,
  quietStep,
  quoteNudge,
  renewDue,
  type Lead,
  type LeadEvent,
  type LeadPatch,
  type LeadSummary,
  type Stage,
  WON,
} from "@/lib/leads/leads";

/** The desk's own lists, beside the stages. */
const LISTS = ["needs", "open", "upcoming", "snoozed", "archived", "trash", "tests"] as const;
/** A list of leads `inFilter` answers: a stage, or one of the desk's own lists. */
export type Filter = (typeof LISTS)[number] | Stage;
/** A tab or command id that names a Filter. */
export const isFilter = (v: unknown): v is Filter => isStage(v) || (LISTS as readonly unknown[]).includes(v);

/** The desk's three layouts, by window width. */
export type Size = "phone" | "mid" | "wide";
/** A request to the lead desk's routes: `path` is under /api/leads ("" the leads themselves, "/templates", "/log?id=..."). */
export const deskCall = <T = Record<string, unknown>>({ path = "", ...init }: RequestInit & { path?: string } = {}) =>
  adminCall<T>(`/api/leads${path}`, init);

/** One hand change to a lead, sent by its plain id (never its KV key); answers with the lead as stored.
    `rev`: the lead's `rev` as this screen read it; the server answers 409 (`STALE`) when another write came since. */
export const sendLeadPatch = (id: string, body: LeadPatch, rev?: number) =>
  deskCall<{ lead: Lead }>({ method: "PATCH", body: JSON.stringify({ id, ...body, ...(rev !== undefined ? { rev } : {}) }) }).then(
    (o) => o.lead,
  );

/** A change to the open lead; answers with the lead as stored. */
export type Patch = (b: LeadPatch) => Promise<Lead>;

/** A licence's end date, "Mar 4, 2027". */
export const endDay = (end: string) =>
  new Date(`${end}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Date.now behind a call: the desk reads the clock in render, which the React compiler lint refuses for a bare Date.now(). */
export const now = () => Date.now();

/** A day in Pacific time as YYYY-MM-DD, today by default. */
export const ymdPT = (t: Date | number = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(t);
/** A YYYY-MM-DD day moved by n days. */
export const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const isSnoozed = (l: LeadSummary) => !!l.snoozeUntil && Date.parse(l.snoozeUntil) > now();
/** The step of a quote whose snooze ran out with no word from them. */
export const NO_REPLY = "No reply: follow up";
/** A quote he put off "if they don't reply" until a day that has come: they did not write (that clears it) and he has not mailed since.
    A plain snooze, or the Done swipe, is not that.
    A snooze from before the quote went out says nothing about it. */
const noReply = (l: LeadSummary & { events?: LeadEvent[] }) => {
  if (!LEAD_RULES || listStage(l) !== "Quoted" || !l.ifNoReply || !l.snoozeUntil) return false;
  const until = Date.parse(l.snoozeUntil);
  if (until > now() || until < Date.parse(l.stageAt)) return false;
  // The list has `mail`; the whole lead has its events.
  const mail = l.mail ?? (l.events && lastMail(l.events));
  return !(mail && !mail.in && Date.parse(mail.at) > until);
};
/** Archived or in the trash: out of every list but its own. */
export const isSetAside = (l: LeadSummary) => !!(l.archivedAt || l.trashedAt);
/** A test, kept out of every list but Tests (admin UX review item 8): a name starting with TEST or QA TEST, his own
    name, or hello@ itself (and its +tags). His other addresses are a secret (ADMIN_EMAILS), so they go by his name. */
export const isTest = (l: Pick<LeadSummary, "name" | "email">) =>
  /^(?:qa\W*)?test\b/i.test(l.name.trim()) || /^julian gigola$/i.test(l.name.trim()) || /^hello(?:\+[^@]*)?@juliangigola\.com$/i.test(l.email);
/** His reminder has come round: it beats a snooze. */
export const reminderDue = (l: LeadSummary) => !!l.due && Date.parse(l.due) <= now();
/** The desk's search: name, email, type of shoot or their message. */
export const matches = (l: LeadSummary, words: string) =>
  !words || [l.name, l.email, l.kind, l.snippet].some((v) => v?.toLowerCase().includes(words));
/** A licence ending soon brings back even a Delivered lead; a snooze holds it off. */
export const needsRenewal = (l: LeadSummary) => !isSnoozed(l) && renewDue(l, now());
export function needsMe(l: LeadSummary) {
  if (isTest(l)) return false;
  if (needsRenewal(l)) return true;
  if (isSetAside(l) || isClosed(l)) return false;
  if (reminderDue(l)) return true;
  if (isSnoozed(l)) return false;
  return noReply(l) || l.unread || !!l.mail?.in || isLate(l, now()) || !!l.flags?.length || !!paperDue(l, now()) || !!myMove(l, now()) || !!quietStep(l, now());
}

/** Days of silence after his last mail before a lead counts as gone quiet. */
export const QUIET_DAYS = 3;
/**
 * Open leads where his mail was the last word, three days or more ago: longest silence first. Still open means not a
 * test, archived or trashed, lost, booked (Confirmed and after), snoozed past `at`, or holding a date still to come.
 * Their mail after his lands in `mail.in`, which ends the silence.
 */
export function goneQuiet(leads: LeadSummary[], at: number): LeadSummary[] {
  const since = (l: LeadSummary) => Date.parse(l.mail!.at);
  return leads
    .filter(
      (l) =>
        !!l.mail &&
        !l.mail.in &&
        at - since(l) >= QUIET_DAYS * DAY_MS &&
        !isTest(l) &&
        !isSetAside(l) &&
        !isClosed(l) &&
        !WON.includes(l.stage) &&
        !(l.snoozeUntil && Date.parse(l.snoozeUntil) > at) &&
        !datesOf(l).some((d) => Date.parse(d) > at),
    )
    .sort((a, b) => since(a) - since(b));
}

/** What to do next, in a word or two, and whether it is late. */
export function nextStep(l: LeadSummary): string | null {
  // A due reminder on a stage that has its own short step shows the step; the reminder's text stays in the lead.
  if (reminderDue(l)) return myMove(l, now()) ?? (l.dueText || "Your reminder");
  if (l.flags?.includes("stuck")) return "Refund or rebook";
  if (l.flags?.includes("no-deposit")) return "Ask for the deposit";
  const paper = paperDue(l, now());
  if (paper) return paper === "contract" ? "Sign contract" : "Sign release";
  if (needsRenewal(l)) return "Renew licence";
  if (l.flags?.includes("unsorted")) return "New from email: reply or trash";
  // Left the booking page with nothing written: a nudge is the step, not a reply.
  if (l.abandoned && !l.mail?.in) return "Follow up";
  // They wrote last: answering beats the stage's own step.
  if (listStage(l) === "Inquiry" || l.mail?.in) return "Reply";
  if (l.stage === "Quoted") return quoteNudge(l, now()) ?? (noReply(l) ? NO_REPLY : null);
  return myMove(l, now()) ?? quietStep(l, now());
}

/** What a row says in place of the stage for someone who left the booking page: it was never an inquiry. */
export const LEFT_BOOKING = "Left the booking";
/** The stage in words, and how it ended there: "Lost at Quoted", "Declined at Inquiry". */
export const stageLabel = (l: Pick<Lead, "stage" | "outcome">): string =>
  l.outcome ? `${l.outcome === "lost" ? "Lost" : "Declined"}${l.stage === "Lost" ? "" : ` at ${l.stage}`}` : l.stage;
export const stageWord = (l: LeadSummary) => (l.abandoned ? LEFT_BOOKING : stageLabel(l));

/** A date is a call while the call is booked, and stays one once it is done and the quote is out: a quoted lead cannot have shot yet. */
export const isCall = (l: Pick<Lead, "stage" | "when">) =>
  l.stage === "Call booked" || (l.stage === "Quoted" && !!l.when && Date.parse(l.when) < now());
/** The day of the shoot, never a call's: the instant, or undefined. */
export const shootDay = (l: Pick<Lead, "stage" | "when" | "shootOn">) => (l.shootOn || !isCall(l) ? sessionIso(l) : undefined);

/** The next call or shoot on a lead, from two hours ago on, or undefined. */
export const nextDate = (l: LeadSummary): string | undefined =>
  datesOf(l)
    .filter((d) => Date.parse(d) > now() - 2 * 3600e3)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];

export function inFilter(l: LeadSummary, f: Filter) {
  if (f === "trash") return !!l.trashedAt;
  if (f === "archived") return !!l.archivedAt && !l.trashedAt;
  if (f === "tests") return isTest(l) && !isSetAside(l);
  if (isTest(l)) return false;
  if (f === "needs") return needsMe(l);
  if (isSetAside(l)) return false;
  if (f === "upcoming") return !!nextDate(l) && !isClosed(l);
  if (f === "snoozed") return isSnoozed(l);
  if (f === "open") return !isClosed(l);
  return listStage(l) === f && !isSnoozed(l);
}

export const ago = (iso: string) => {
  const mins = Math.round((now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${Math.max(1, mins)} min`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} h`;
  return `${Math.round(mins / 1440)} d`;
};
const UNITS = { min: "minute", h: "hour", d: "day" } as const;
/** `ago` in words: "3 days ago". */
export const agoLong = (iso: string) => {
  const [n, unit] = ago(iso).split(" ");
  return new Intl.RelativeTimeFormat("en-US").format(-n, UNITS[unit as keyof typeof UNITS]);
};
export const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }).format(new Date(iso));
export const dateTimeLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

/** Whole dollars, the minus before the sign (-$50, never $-50), as `usd` does. */
export const dollarsLabel = (n: number) => `${Math.round(n) < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
export const centsLabel = (cents: number) =>
  `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Where a lead sits on the home list. */
export type Group = "now" | "week" | "waiting";

/** Where a lead sits on the home list, or null when it is not open. `at` is when the list loaded. */
export const groupAt =
  (at: number) =>
  (l: LeadSummary): Group | null => {
    if (inFilter(l, "needs")) return "now";
    if (!inFilter(l, "open")) return null;
    if (inFilter(l, "upcoming") && Date.parse(nextDate(l)!) < at + WEEK_MS) return "week";
    return "waiting";
  };

