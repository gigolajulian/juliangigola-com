/* ── the lead desk as a CRM ───────────────────────────────────────
 * What a CRM usually has, all of it.
 * Leads added by hand (DMs, texts, referrals), merging two records of one
 * person, the numbers (inquiries a week, reply time, booked rate, where
 * bookings come from, quotes), an export, and reply templates.
 * Pure functions: `app/api/leads` reads and writes, these decide.
 * ─────────────────────────────────────────────────────────────── */

import { sourceGroup } from "@/lib/leads/source";
import { DAY_MS, TZ, WEEK_MS } from "@/lib/time-zone";
import { canonicalEmail } from "@/lib/seal";
import { siteBooked } from "@/lib/leads/job";
import { sessionIso } from "@/lib/leads/shoot-day";
import { isStage, listStage, outcomeOf, stalledAt, STAGES, withJob, WON, type Lead, type LeadEvent, type Person, type ShootPlan, type Stage, type Task } from "./leads";
import { balance, dueOf, isOpen, PAID_BEFORE } from "./invoice";
import { csvCell, paidTotal, type MasterEntry } from "./activity-log";
import { byCodeUnit } from "@/lib/utils";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import { asRecord, isRecord } from "@/lib/json";

/** A lead's identity: the address, or an Instagram handle or phone for someone who never wrote from one. */
export function identity(o: { email?: unknown; ig?: unknown; phone?: unknown }): string | null {
  const email = clip(o.email)?.toLowerCase();
  if (email?.includes("@") && !email.startsWith("@")) return email;
  const ig = clip(o.ig)?.replace(/^@/, "").toLowerCase();
  if (ig && /^[a-z0-9._]{1,30}$/.test(ig)) return `ig:@${ig}`;
  const tel = clip(o.phone)?.replace(/[^\d+]/g, "");
  if (tel && tel.replace(/\D/g, "").length >= 7) return `tel:${tel}`;
  return null;
}

/** Whether there is an address to reply to (not an Instagram or phone identity). */
export const mailable = (email: string) => email.includes("@") && !email.startsWith("ig:") && !email.startsWith("tel:");

/** A trimmed string cut to `n`, or undefined for anything else or a blank one. */
export const clip = (v: unknown, n = Infinity) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);

/** People a lead holds at most: a brand job is a handful. */
export const PEOPLE_MAX = 12;
/** A plain address the mail binding will take as a cc: one bad one fails the whole gallery mail. */
const ADDRESS = /^[^\s@<>(),;:"\[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

/** The people list from the desk, checked: real addresses, none twice, never the lead's own. Copy on unless unticked. */
export function cleanPeople(v: unknown, own: string): Person[] | { error: string } {
  if (!Array.isArray(v)) return { error: "Bad people list." };
  if (v.length > PEOPLE_MAX) return { error: `${PEOPLE_MAX} people at most.` };
  const seen = new Set<string>();
  const out: Person[] = [];
  for (const raw of v) {
    const x = asRecord(raw);
    const email = clip(x.email, 120)?.toLowerCase();
    if (!email || !ADDRESS.test(email)) return { error: `${email ? `"${email}"` : "A blank"} is not an email address.` };
    if (canonicalEmail(email) === canonicalEmail(own)) return { error: "That is the lead's own address." };
    if (seen.has(canonicalEmail(email))) continue;
    seen.add(canonicalEmail(email));
    const p: Person = { name: clip(x.name, 80) ?? email.split("@")[0], email };
    const role = clip(x.role, 40);
    const phone = clip(x.phone, 40);
    if (role) p.role = role;
    if (phone) p.phone = phone;
    if (x.cc === false) p.cc = false;
    out.push(p);
  }
  return out;
}

/** Frames a plan holds, tasks a lead holds, shots a list holds: a shoot's prep, not a project tracker. */
export const REFS_MAX = 4;
export const TASKS_MAX = 40;
export const SHOTS_MAX = 30;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** One of his own frames, as the site path: `/work/...` (or a full juliangigola.com URL to one). */
export function framePath(v: unknown): string | undefined {
  const s = clip(v, 300)?.replace(/^https?:\/\/(www\.)?juliangigola\.com/i, "");
  return s && /^\/(work|hero|covers)\/[\w./-]+\.(jpe?g|png|webp|avif)$/i.test(s) && !s.includes("..") ? s : undefined;
}
/** A cosmos.so board link, https only; anything else is dropped. */
export function cosmosLink(v: unknown): string | undefined {
  const s = clip(v, 300);
  if (!s) return undefined;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === "https:" && /(^|\.)cosmos\.so$/i.test(u.hostname) ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** The plan from the desk, checked and cut; null when nothing is left in it. Team: only addresses of the lead's people. */
export function cleanPlan(x: unknown, people: Person[] = []): ShootPlan | null | { error: string } {
  if (x === null) return null;
  if (!isRecord(x)) return { error: "Bad plan." };
  const refs = (Array.isArray(x.refs) ? x.refs : [])
    .map(framePath)
    .filter((r): r is string => !!r)
    .slice(0, REFS_MAX);
  if (Array.isArray(x.refs) && x.refs.some((r) => clip(r, 300) && !framePath(r)))
    return { error: "References are your own frames: paste a /work/ link." };
  if (clip(x.cosmos, 300) && !cosmosLink(x.cosmos)) return { error: "That is not a cosmos.so link." };
  const shots = (Array.isArray(x.shots) ? x.shots : []).slice(0, SHOTS_MAX).flatMap((raw) => {
    const o = asRecord(raw);
    const text = clip(o.text, 120);
    return text ? [{ text, ...(o.done === true ? { done: true } : {}) }] : [];
  });
  const sh = asRecord(x.sheet);
  const ours = new Set(people.map((p) => canonicalEmail(p.email)));
  const team = (Array.isArray(sh.team) ? sh.team : [])
    .filter((e): e is string => typeof e === "string" && ours.has(canonicalEmail(e)))
    .map((e) => e.toLowerCase());
  const sheet = {
    call: clip(sh.call, 20),
    window: clip(sh.window, 60),
    place: clip(sh.place, 120),
    bring: clip(sh.bring, 200),
    ...(team.length ? { team } : {}),
  };
  for (const k of Object.keys(sheet) as (keyof typeof sheet)[]) if (sheet[k] === undefined) delete sheet[k];
  const plan: ShootPlan = {
    ...(clip(x.brief, 1000) ? { brief: clip(x.brief, 1000) } : {}),
    ...(refs.length ? { refs } : {}),
    ...(cosmosLink(x.cosmos) ? { cosmos: cosmosLink(x.cosmos) } : {}),
    ...(shots.length ? { shots } : {}),
    ...(Object.keys(sheet).length ? { sheet } : {}),
  };
  return Object.keys(plan).length ? plan : null;
}

/** The task list from the desk, checked. `old` keeps each done time; a task newly done gets `at` and a timeline line. */
export function cleanTasks(
  v: unknown,
  old: Task[] = [],
  people: Person[] = [],
  at = new Date().toISOString(),
): { tasks: Task[]; events: LeadEvent[] } | { error: string } {
  if (!Array.isArray(v)) return { error: "Bad task list." };
  if (v.length > TASKS_MAX) return { error: `${TASKS_MAX} tasks at most.` };
  const ours = new Set(people.map((p) => canonicalEmail(p.email)));
  const seen = new Set<string>();
  const tasks: Task[] = [];
  const events: LeadEvent[] = [];
  for (const raw of v) {
    const x = asRecord(raw);
    const text = clip(x.text, 80);
    if (!text) return { error: "A task needs words." };
    const id = clip(x.id, 24)?.replace(/[^\w-]/g, "") || Math.random().toString(36).slice(2, 10);
    if (seen.has(id)) continue;
    seen.add(id);
    const due = typeof x.due === "string" && DAY_RE.test(x.due) && !isNaN(Date.parse(x.due)) ? x.due : undefined;
    const who = typeof x.who === "string" && ours.has(canonicalEmail(x.who)) ? x.who.toLowerCase() : undefined;
    const was = old.find((t) => t.id === id);
    const doneAt = x.doneAt ? (was?.doneAt ?? at) : undefined;
    if (doneAt && !was?.doneAt) events.push({ at, kind: "task", ref: `task:${id}`, note: text });
    tasks.push({ id, text, ...(due ? { due } : {}), ...(who ? { who } : {}), ...(doneAt ? { doneAt } : {}) });
  }
  return { tasks, events };
}

/** The call sheet as a Gmail draft to the client and the team: short, so the link stays well under what Gmail takes. */
export function callSheet(l: Pick<Lead, "name" | "email" | "when" | "shootOn" | "kind" | "people" | "plan">): {
  to: string;
  subject: string;
  body: string;
} {
  const p = l.plan ?? {};
  const sh = p.sheet ?? {};
  const team = (l.people ?? []).filter((x) => sh.team?.includes(x.email));
  const shoot = sessionIso(l);
  const day = shoot
    ? new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }).format(new Date(shoot))
    : "";
  const rows = [
    sh.call ? `Call: ${sh.call}` : "",
    sh.window ? `Shoot: ${sh.window}` : "",
    sh.place ? `Where: ${sh.place}` : "",
    team.length ? `Team: ${team.map((x) => `${x.name}${x.role ? ` (${x.role})` : ""}`).join(", ")}` : "",
    sh.bring ? `Bring: ${sh.bring}` : "",
  ].filter(Boolean);
  const shots = (p.shots ?? []).slice(0, 12).map((s) => `- ${s.text}`);
  const body = [
    "Hi all,",
    "",
    `Here is the call sheet${day ? ` for ${day}` : ""}.`,
    "",
    ...rows,
    ...(shots.length ? ["", "Shot list:", ...shots] : []),
    ...(p.cosmos ? ["", `Board: ${p.cosmos}`] : []),
    "",
    "Julian",
  ].join("\n");
  return { to: [l.email, ...team.map((x) => x.email)].join(","), subject: `Call sheet${day ? `: ${day}` : ""}`, body: body.slice(0, 1800) };
}

/** A lead he added by hand: read already (it is his own news), at the stage he picked. */
export function manualLead(given: Record<string, unknown>, at: string): Lead | { error: string } {
  const name = clip(given.name, 80);
  if (!name) return { error: "A name, please." };
  const email = identity(given);
  if (!email) return { error: "An email, an Instagram handle or a phone number, please." };
  const stage = isStage(given.stage) ? given.stage : "Inquiry";
  const lead: Lead = {
    email,
    name,
    stage,
    stageAt: at,
    firstAt: at,
    lastAt: at,
    unread: false,
    phone: clip(given.phone, 40),
    ig: clip(given.ig, 31)?.replace(/^@?/, "@"),
    company: clip(given.company, 80),
    kind: clip(given.kind, 40)?.toLowerCase(),
    source: clip(given.source, 40),
    notes: clip(given.notes, 5000),
    events: [{ at, kind: "added", note: clip(given.source, 40) }],
  };
  for (const k of Object.keys(lead) as (keyof Lead)[]) if (lead[k] === undefined) delete lead[k];
  return lead;
}

/**
 * Two records of one person folded into one: the timelines together, the
 * furthest stage (an open lead's over a lost one's), the latest booking, nothing he typed lost. The other
 * record's address is kept in the notes so a search still finds it.
 */
export function merge(into: Lead, from: Lead, at: string): Lead {
  const rank = (s: Stage) => (s === "Lost" ? -1 : STAGES.indexOf(s));
  const events = [...into.events, ...from.events]
    .filter((e, i, all) => !e.ref || all.findIndex((x) => x.ref === e.ref && x.kind === e.kind) === i)
    .sort((a, b) => a.at.localeCompare(b.at));
  const ahead = rank(listStage(from)) > rank(listStage(into)) ? from : into;
  const notes = [into.notes, from.notes, `Also: ${from.email}`].filter(Boolean).join("\n\n");
  const out: Lead = {
    ...from,
    ...into,
    stage: ahead.stage,
    stageAt: ahead.stageAt,
    outcome: ahead.outcome,
    outcomeAt: ahead.outcomeAt,
    firstAt: into.firstAt < from.firstAt ? into.firstAt : from.firstAt,
    lastAt: into.lastAt > from.lastAt ? into.lastAt : from.lastAt,
    unread: into.unread || from.unread,
    when: [into.when, from.when]
      .filter((w): w is string => !!w)
      .sort(byCodeUnit)
      .pop(),
    // A merge is him sorting it: "unsorted" goes.
    flags: [...new Set([...(into.flags ?? []), ...(from.flags ?? [])])].filter((f) => f !== "unsorted"),
    notes: notes.slice(0, 5000),
    invoices: [...(from.invoices ?? []), ...(into.invoices ?? [])].sort((a, b) => a.at.localeCompare(b.at)),
    quotes: [...(from.quotes ?? []), ...(into.quotes ?? [])].sort((a, b) => a.at.localeCompare(b.at)),
    asks: [...(from.asks ?? []), ...(into.asks ?? [])].sort((a, b) => a.at.localeCompare(b.at)),
    // Both records' tasks; this one's plan, or the other's when this has none.
    tasks: [...(into.tasks ?? []), ...(from.tasks ?? []).filter((t) => !into.tasks?.some((x) => x.id === t.id))],
    plan: into.plan ?? from.plan,
    // Both records' people, once each, never this lead's own address. The other record's address joins them, so its mail keeps landing here.
    people: [
      ...(into.people ?? []),
      ...(from.people ?? []),
      ...(mailable(from.email) ? [{ name: from.name, email: from.email }] : []),
    ].filter(
      (p, i, all) =>
        canonicalEmail(p.email) !== canonicalEmail(into.email) &&
        all.findIndex((x) => canonicalEmail(x.email) === canonicalEmail(p.email)) === i,
    ),
    events: [...events, { at, kind: "merge" as const, note: from.name }].slice(-50),
  };
  if (!out.flags?.length) delete out.flags;
  // A merge is him sorting it: "left the booking" goes with "unsorted".
  delete out.abandoned;
  if (!out.when) delete out.when;
  // One of them is booked on the site: that is the shoot's date.
  if (siteBooked(out)) delete out.shootOn;
  if (!out.outcome) delete out.outcome;
  if (!out.outcomeAt) delete out.outcomeAt;
  // The other record's yes was to its own quote, not to this one's.
  if (!into.quoteYes && ((into.quote !== undefined && into.quote !== from.quote) || into.quotes?.length)) delete out.quoteYes;
  if (!out.invoices?.length) delete out.invoices;
  if (!out.quotes?.length) delete out.quotes;
  if (!out.people?.length) delete out.people;
  if (!out.tasks?.length) delete out.tasks;
  if (!out.plan) delete out.plan;
  // The job at hand read again from both timelines: of two deposits the one paid last is its own, the other the job's before.
  const links = [into.deposit, from.deposit].filter((d) => d !== undefined);
  const paid = events.findLast((e) => e.kind === "payment" && e.ref && links.some((d) => d.endsWith(e.ref!)));
  const deposit = links.find((d) => paid && d.endsWith(paid.ref!)) ?? links[0];
  const was = links.find((d) => d !== deposit) ?? into.job?.was ?? from.job?.was;
  const back = withJob({ ...out, ...(deposit ? { deposit } : {}), job: { at: "", ...(was ? { was } : {}) } }, events);
  return back.job?.at ? back : out;
}

/** "Hi {first}" and friends, filled for one lead. */
export type Template = { id: string; name: string; subject: string; body: string };
export const TEMPLATES: Template[] = [
  {
    id: "quote",
    name: "Quote",
    subject: "Your {kind} quote",
    body: "Hi {first},\n\nThanks for the details. Here is what I would suggest for the {kind} shoot, and what it costs:\n\n\n\nIf that works, I will hold a date for you.\n\nJulian",
  },
  {
    id: "book",
    name: "Booking link",
    subject: "Booking a time",
    body: "Hi {first},\n\nYou can pick a time here: https://juliangigola.com/book\n\nJulian",
  },
  {
    id: "follow",
    name: "Follow up",
    subject: "Checking in",
    body: "Hi {first},\n\nChecking in on the {kind} shoot. Happy to answer anything, or hold a date while you decide.\n\nJulian",
  },
  {
    id: "nudge1",
    name: "Nudge 1",
    subject: "Your {kind} quote",
    body: "Hi {first},\n\nChecking in on the quote I sent for the {kind} shoot. Any questions, just ask.\n\nJulian",
  },
  {
    id: "nudge2",
    name: "Nudge 2",
    subject: "Your {kind} quote",
    body: "Hi {first},\n\nI still have a few dates open this month if you want one held. Here is a recent shoot close to what you described:\n\n\n\nJulian",
  },
  {
    id: "nudge3",
    name: "Last nudge",
    subject: "Your {kind} quote",
    body: "Hi {first},\n\nI haven’t heard back, so I’ll close this out unless you want to keep going. If the timing changes, write any time.\n\nJulian",
  },
  {
    id: "renew",
    name: "Renew licence",
    subject: "Renewing your licence",
    body: "Hi {first},\n\nThe licence on the photos ({licence}) ends on {ends}. If you still need them after that, I can renew it. Same terms, or tell me what changed and I will quote it.\n\nJulian",
  },
  {
    id: "decline",
    name: "Not a fit",
    subject: "Your {kind} inquiry",
    body: "Hi {first},\n\nThank you for thinking of me. This one is not a fit for my schedule right now, but I hope it goes well.\n\nJulian",
  },
];
export function fillTemplate(text: string, l: Pick<Lead, "name" | "kind" | "when" | "shootOn" | "licence">): string {
  const shoot = sessionIso(l);
  const when = shoot
    ? new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }).format(new Date(shoot))
    : "";
  return text
    .replace(/\{first\}/g, l.name.split(/\s+/)[0] ?? "")
    .replace(/\{name\}/g, l.name)
    .replace(/\{kind\}/g, (l.kind ?? "shoot").replace(/-/g, " "))
    .replace(/\{when\}/g, when)
    .replace(/\{licence\}/g, l.licence?.use ?? "")
    .replace(
      /\{ends\}/g,
      l.licence
        ? new Date(`${l.licence.end}T12:00:00Z`).toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
            timeZone: "UTC",
          })
        : "",
    );
}
/** Templates as he saved them, or the defaults; anything malformed is dropped. */
export function cleanTemplates(v: unknown): Template[] {
  if (!Array.isArray(v)) return TEMPLATES;
  const saved = v
    .filter(
      (t): t is Template =>
        !!t && typeof t === "object" && typeof t.name === "string" && typeof t.subject === "string" && typeof t.body === "string",
    )
    .slice(0, 30)
    .map((t, i) => ({
      id: typeof t.id === "string" && t.id ? t.id.slice(0, 40) : `t${i}`,
      name: t.name.slice(0, 60),
      subject: t.subject.slice(0, 200),
      body: t.body.slice(0, 5000),
    }));
  // Quote nudges came after his first save: added to a saved list, so a deleted one comes back.
  return [...saved, ...TEMPLATES.filter((t) => t.id.startsWith("nudge") && !saved.some((s) => s.id === t.id))];
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export type Stats = {
  total: number;
  weeks: { start: string; inquiries: number; booked: number }[];
  replyHours: number | null;
  bookedRate: number | null;
  /** `paid`: dollars paid by that source's leads, less refunds. */
  sources: { source: string; leads: number; booked: number; paid: number }[];
  /** Dollars paid per month, the last 12, oldest first (Pacific months, `YYYY-MM`). */
  paidByMonth: { month: string; paid: number }[];
  lost: { reason: string; n: number }[];
  /** The stage each lost or declined lead stalled at, in stage order; only with lib/flags/leadrules.ts on. */
  dropped?: { stage: Stage | "Not recorded"; lost: number; declined: number }[];
  pipeline: number;
  won: number;
  stages: Partial<Record<Stage, number>>;
  /** Clients with two or more bookings or calls in their log. */
  repeat: number;
  /** Paid less refunds, averaged over clients who paid anything. */
  lifetime: number | null;
  top: { name: string; sessions: number; paid: number }[];
  /** What open leads are likely to bring: each one's quote less paid, times its stage's FORECAST_WEIGHT. */
  forecast: number;
};

/** How likely a lead at each stage is to pay its balance (Bookings mock, 2026-12-02). Delivered and Lost are not open. */
export const FORECAST_WEIGHT: Partial<Record<Stage, number>> = {
  Inquiry: 0.1,
  Replied: 0.2,
  "Call booked": 0.4,
  Quoted: 0.5,
  Confirmed: 0.9,
  Shot: 1,
  Invoiced: 1,
  Selecting: 1,
};

/** The desk's numbers. Trash is left out; archived leads count. `master`: the whole activity log, for repeat clients and lifetime value. */
export function stats(all: (Lead & { id?: string })[], now: number, master: MasterEntry[] = []): Stats {
  const leads = all.filter((l) => !l.trashedAt);
  const byLead = new Map<string, Lead["events"]>();
  for (const m of master) byLead.set(m.lead, [...(byLead.get(m.lead) ?? []), m.event]);
  const clients = leads.flatMap((l) => {
    const log = (l.id && byLead.get(l.id)) || [];
    return [{ name: l.name, sessions: log.filter((e) => e.kind === "booking" || e.kind === "call").length, paid: paidTotal(log) }];
  });
  const paying = clients.filter((c) => c.paid > 0);
  // Weeks start Monday, Pacific time is close enough at this scale.
  const monday = (t: number) => {
    const d = new Date(t);
    d.setUTCHours(0, 0, 0, 0);
    return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS;
  };
  const start = monday(now) - 11 * WEEK_MS;
  const weeks = Array.from({ length: 12 }, (_, i) => ({
    start: new Date(start + i * WEEK_MS).toISOString().slice(0, 10),
    inquiries: 0,
    booked: 0,
  }));
  const at = (iso: string) => Math.floor((Date.parse(iso) - start) / WEEK_MS);
  for (const l of leads) {
    const i = at(l.firstAt);
    if (i >= 0 && i < 12) weeks[i].inquiries++;
    const b = l.events.find((e) => e.kind === "booking" || (e.kind === "stage" && WON.includes(e.note as Stage)));
    const j = b ? at(b.at) : -1;
    if (j >= 0 && j < 12) weeks[j].booked++;
  }
  // First answer: from the first inquiry to the first move off Inquiry.
  const waits = leads.flatMap((l) => {
    const asked = l.events.find((e) => e.kind === "inquiry");
    const moved = asked && l.events.find((e) => (e.kind === "stage" || (e.kind === "outcome" && !!e.note)) && e.at >= asked.at && e.note !== "Inquiry");
    return asked && moved ? [(Date.parse(moved.at) - Date.parse(asked.at)) / 3600e3] : [];
  });
  // Booked rate over leads old enough to have been decided (a week in).
  const decided = leads.filter((l) => now - Date.parse(l.firstAt) > WEEK_MS);
  const won = (l: Lead) => outcomeOf(l) === "won";
  const src = new Map<string, { leads: number; booked: number; paid: number }>();
  leads.forEach((l, i) => {
    const k = sourceGroup(l.source) || "Not recorded";
    const s = src.get(k) ?? { leads: 0, booked: 0, paid: 0 };
    s.leads++;
    if (won(l)) s.booked++;
    s.paid += clients[i].paid;
    src.set(k, s);
  });
  // Dollars by month, from the same log paid total reads; trash left out as above.
  const month = (t: number | string) => new Date(t).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
  const [y, mo] = month(now).split("-").map(Number);
  const paidByMonth = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, mo - 12 + i, 1));
    return { month: d.toISOString().slice(0, 7), paid: 0 };
  });
  const live = new Set(leads.flatMap((l) => (l.id ? [l.id] : [])));
  for (const m of master) {
    if (!live.has(m.lead)) continue;
    const row = paidByMonth.find((r) => r.month === month(m.event.at));
    if (row) row.paid += paidTotal([m.event]);
  }
  const lost = new Map<string, number>();
  const ended = leads.filter((l) => listStage(l) === "Lost");
  for (const l of ended) lost.set(l.lostReason || "No reason given", (lost.get(l.lostReason || "No reason given") ?? 0) + 1);
  const dropped = [...STAGES, "Not recorded" as const].flatMap((stage) => {
    // A lead at the old stage Lost says where it stood only on its log.
    const at = (l: Lead & { id?: string }) =>
      (l.stage !== "Lost" ? l.stage : (stalledAt((l.id && byLead.get(l.id)) || []) ?? stalledAt(l.events))) ?? "Not recorded";
    const here = ended.filter((l) => at(l) === stage);
    const declined = here.filter((l) => l.outcome === "declined").length;
    return here.length ? [{ stage, lost: here.length - declined, declined }] : [];
  });
  const stages: Partial<Record<Stage, number>> = {};
  for (const l of leads) stages[listStage(l)] = (stages[listStage(l)] ?? 0) + 1;
  return {
    total: leads.length,
    weeks,
    replyHours: median(waits),
    bookedRate: decided.length ? decided.filter(won).length / decided.length : null,
    sources: [...src].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.leads - a.leads),
    paidByMonth,
    lost: [...lost].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n),
    ...(LEAD_RULES ? { dropped } : {}),
    pipeline: leads.filter((l) => listStage(l) === "Quoted" && !l.archivedAt).reduce((n, l) => n + (l.quote ?? 0), 0),
    won: leads.filter(won).reduce((n, l) => n + (l.quote ?? 0), 0),
    stages,
    repeat: clients.filter((c) => c.sessions >= 2).length,
    lifetime: paying.length ? paying.reduce((n, c) => n + c.paid, 0) / paying.length : null,
    top: paying.sort((a, b) => b.paid - a.paid).slice(0, 10),
    // Archived leads are set aside, not open.
    forecast: Math.round(
      leads.reduce(
        (n, l, i) =>
          l.archivedAt || l.quote === undefined ? n : n + Math.max(0, l.quote - clients[i].paid) * (FORECAST_WEIGHT[listStage(l)] ?? 0),
        0,
      ),
    ),
  };
}

export type LedgerRow = { at: string; name: string; kind: "payment" | "invoice-paid" | "refund"; amount: number; note?: string };
/** One won lead with money still owed: the quote less what the log has paid. `state`: the open invoice and its due date, else the deposit. */
export type OwedRow = {
  id: string;
  name: string;
  kind?: string;
  when?: string;
  quote: number;
  paid: number;
  owed: number;
  state: { label: string; tone: "late" | "deposit" | "neutral" };
};
export type Ledger = {
  rows: LedgerRow[];
  paidAll: number;
  paidMonth: number;
  outstanding: number;
  /** The same sum as `outstanding`, per lead, most owed first. */
  owed: OwedRow[];
  paidLastMonth: number;
  /** The last 6 months, oldest first, this month last; net of refunds. */
  byMonth: { month: string; paid: number }[];
  /** This calendar year by the lead's session type, most first; a lead with no type is "Other". */
  byKind: { kind: string; paid: number }[];
};
/** A form type or booking slug as a label: "studio-digitals" is "Studio digitals". */
export const kindLabel = (k?: string) => {
  const s = (k ?? "").replace(/[-_]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : "Other";
};
const MONEY_KINDS = new Set(["payment", "invoice-paid", "refund"]);

/** Every payment on the desk from the activity log (Stripe, invoices marked paid, money logged by hand, refunds), newest first,
 *  and its totals. Outstanding: on a won lead, the quote less what it has paid; an old job with no payment on record
 *  (first seen before PAID_BEFORE) counts as settled, as its invoices do. Trash is left out. */
export function ledger(all: (Lead & { id?: string })[], now: number, master: MasterEntry[] = [], cap = 200): Ledger {
  const live = new Set(all.filter((l) => !l.trashedAt && l.id).map((l) => l.id!));
  const money = master.filter((m) => live.has(m.lead) && MONEY_KINDS.has(m.event.kind));
  const month = (t: number | string) => new Date(t).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
  const thisMonth = month(now);
  const byLead = new Map<string, LeadEvent[]>();
  for (const m of money) byLead.set(m.lead, [...(byLead.get(m.lead) ?? []), m.event]);
  const today = new Date(now).toLocaleDateString("en-CA", { timeZone: TZ });
  const owed: OwedRow[] = [];
  for (const l of all) {
    if (l.trashedAt || outcomeOf(l) !== "won" || l.quote === undefined) continue;
    const paid = paidTotal((l.id && byLead.get(l.id)) || []);
    if (paid <= 0 && l.firstAt < PAID_BEFORE) continue;
    const left = Math.max(0, l.quote - paid);
    if (left <= 0) continue;
    const open = (l.invoices ?? []).filter((i) => isOpen(i) && balance(i) > 0).sort((a, b) => byCodeUnit(dueOf(a), dueOf(b)))[0];
    const due = open && dueOf(open);
    const late = due ? Math.round((Date.parse(today) - Date.parse(due)) / DAY_MS) : 0;
    const state: OwedRow["state"] = open
      ? late > 0
        ? { label: `Invoice ${open.no} · ${late} day${late === 1 ? "" : "s"} late`, tone: "late" }
        : {
            label: `Invoice ${open.no} · due ${new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`,
            tone: "neutral",
          }
      : paid > 0
        ? { label: "Deposit in · due at shoot", tone: "deposit" }
        : { label: "Due at shoot", tone: "neutral" };
    owed.push({ id: l.id ?? l.email, name: l.name, kind: kindLabel(l.kind), when: sessionIso(l), quote: l.quote, paid, owed: left, state });
  }
  owed.sort((a, b) => b.owed - a.owed);
  const outstanding = owed.reduce((n, r) => n + r.owed, 0);
  const [y, mo] = thisMonth.split("-").map(Number);
  const lastMonth = new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
  const byMonth = Array.from({ length: 6 }, (_, i) => ({ month: new Date(Date.UTC(y, mo - 6 + i, 1)).toISOString().slice(0, 7), paid: 0 }));
  const kindOf = new Map(all.map((l) => [l.id, kindLabel(l.kind)]));
  const nameOf = new Map(all.map((l) => [l.id, l.name]));
  const kinds = new Map<string, number>();
  for (const m of money) {
    const at = month(m.event.at);
    const row = byMonth.find((r) => r.month === at);
    if (row) row.paid += paidTotal([m.event]);
    if (at.slice(0, 4) === String(y)) {
      const k = kindOf.get(m.lead) ?? "Other";
      kinds.set(k, (kinds.get(k) ?? 0) + paidTotal([m.event]));
    }
  }
  return {
    rows: money
      .map((m) => ({
        at: m.event.at,
        // The lead's name today (the log keeps the name it had then, sometimes an email), never a Stripe id.
        name: [nameOf.get(m.lead), m.name].find((n) => n && !/^pi_/.test(n)) || m.email,
        kind: m.event.kind as LedgerRow["kind"],
        amount: m.event.kind === "refund" ? -(m.event.amount ?? 0) : (m.event.amount ?? 0),
        note: m.event.note,
      }))
      .sort((a, b) => byCodeUnit(b.at, a.at))
      .slice(0, cap),
    paidAll: paidTotal(money.map((m) => m.event)),
    paidMonth: paidTotal(money.filter((m) => month(m.event.at) === thisMonth).map((m) => m.event)),
    outstanding,
    owed,
    paidLastMonth: paidTotal(money.filter((m) => month(m.event.at) === lastMonth).map((m) => m.event)),
    byMonth,
    byKind: [...kinds]
      .map(([kind, paid]) => ({ kind, paid }))
      .filter((r) => r.paid > 0)
      .sort((a, b) => b.paid - a.paid),
  };
}

/** Every lead as CSV, for his records. Spreadsheet formulas are defused.
 * `paid`: dollars paid per email, from the activity log. Open balance: invoices not settled. */
export function leadsCsv(leads: Lead[], paid: Record<string, number> = {}): string {
  // Once an outcome is stored the column stays, flag or not: such a lead's stage alone reads as open.
  const outcomes = LEAD_RULES || leads.some((l) => l.outcome);
  const cols = [
    "name",
    "email",
    "phone",
    "instagram",
    "company",
    "stage",
    "kind",
    "source",
    "quote",
    "paid total",
    "open balance",
    "lost reason",
    "first seen",
    "last activity",
    "booked for",
    "archived",
    "notes",
    ...(outcomes ? ["outcome"] : []),
  ];
  const rows = leads.map((l) =>
    [
      l.name,
      mailable(l.email) ? l.email : "",
      l.phone,
      l.ig,
      l.company,
      l.stage,
      l.kind,
      sourceGroup(l.source),
      l.quote,
      paid[l.email] ?? 0,
      (l.invoices ?? []).filter(isOpen).reduce((n, v) => n + balance(v), 0),
      l.lostReason,
      l.firstAt,
      l.lastAt,
      sessionIso(l),
      l.archivedAt ? "yes" : "",
      l.notes,
      ...(outcomes ? [outcomeOf(l)] : []),
    ]
      .map(csvCell)
      .join(","),
  );
  return [cols.join(","), ...rows].join("\r\n") + "\r\n";
}

/** The master log as CSV, one row per event, beside `leadsCsv`. Events on a lead with no address to mail (an Instagram or phone identity) are left out. */
export function eventsCsv(rows: MasterEntry[]): string {
  const cols = ["time", "client", "email", "kind", "detail", "amount", "lead id"];
  const body = rows
    .filter((r) => mailable(r.email))
    .map((r) =>
      [r.event.at, r.name, r.email, r.event.kind, r.event.note ?? r.event.mail?.kind ?? "", r.event.amount ?? "", r.lead]
        .map(csvCell)
        .join(","),
    );
  return [cols.join(","), ...body].join("\r\n") + "\r\n";
}
