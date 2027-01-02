/* ── changes Claude makes on a lead, through the connector (`lib/admin/mcp-actions.ts`) ──
 * A stage, a shoot date, a note, a task, a reminder: each goes through the desk's own `patchLead`, tagged `ByClaude`,
 * so the desk's checks apply and every line it logs says Claude. `undoLast` puts back Claude's newest change on a lead,
 * only while what it set still stands: it never takes back Julian's own edit. Nothing here sends, charges or deletes.
 * ─────────────────────────────────────────────────────────────── */
import { openLead, UNOPENABLE, writeLead } from "@/lib/leads/lead-store";
import { patchLead, STALE, UNDO_KEYS, type ByClaude } from "@/lib/leads/lead-patch";
import { isStage, listStage, REMIND_MAX, STAGES, type Lead, type LeadEvent, type Task } from "@/lib/leads/leads";
import { isShootOn, shootIso } from "@/lib/leads/shoot-day";
import { TASKS_MAX } from "@/lib/leads/lead-crm";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import { todayPT } from "@/lib/booking/engine";
import type { InboxKV as KV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";
import type { Refused } from "@/lib/http";

export const NOTE_MAX = 500;
export const TASK_MAX = 80;
const NOTES_MAX = 5000; // what `patchLead` keeps of the notes
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

type Done = { lead: Lead; did: string } | Refused;
const refuse = (error: string, status = 400): Refused => ({ error, status });
/** One line, no control characters. */
const words = (v: unknown) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]+/g, " ").trim() : "");
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

async function open(kv: KV, s: Sealer, id: unknown): Promise<Lead | Refused> {
  if (typeof id !== "string" || !id) return refuse("Which lead?");
  const l = await openLead(kv, s, id);
  if (l === undefined) return refuse(UNOPENABLE, 500);
  return !l || l.trashedAt ? refuse("No such lead.", 404) : l;
}

async function patch(kv: KV, s: Sealer, id: string, l: Lead, given: Record<string, unknown>, c: ByClaude, did: string): Promise<Done> {
  const r = await patchLead(kv, s, { ...given, id, rev: l.rev ?? 0 }, c);
  return "error" in r ? r : { lead: r.lead, did };
}

/** A day from `from` moved by whole years, for the date window. */
const yearsOn = (from: string, n: number) => `${Number(from.slice(0, 4)) + n}${from.slice(4)}`;
function inWindow(day: string, today: string): boolean {
  return day >= yearsOn(today, -1) && day <= yearsOn(today, 3);
}

export async function setStage(kv: KV, s: Sealer, id: string, stage: unknown): Promise<Done> {
  if (!isStage(stage)) return refuse(`Unknown stage. One of: ${STAGES.join(", ")}.`);
  const l = await open(kv, s, id);
  if ("error" in l) return l;
  if (listStage(l) === stage) return refuse(`${l.name} is already at ${stage}. Nothing changed.`, 409);
  return patch(kv, s, id, l, { stage }, {}, `Moved ${l.name} to ${stage}.`);
}

/** `date` "2027-01-08", `time` "15:00" or none, Pacific. */
export async function setShootDate(kv: KV, s: Sealer, id: string, date: unknown, time: unknown): Promise<Done> {
  if (!LEAD_RULES) return refuse("Shoot dates set by hand are off on the desk (the lead rules flag). Nothing changed.", 409);
  const on = typeof time === "string" && time ? `${date}T${time}` : date;
  if (typeof date !== "string" || !DAY.test(date) || (time !== undefined && time !== "" && !(typeof time === "string" && TIME.test(time))) || !isShootOn(on))
    return refuse('Bad date. Give date as "2027-01-08" and time as "15:00" (24 hours, Pacific), or no time.');
  if (!inWindow(date, todayPT())) return refuse("That date is more than a year back or three years ahead.");
  const l = await open(kv, s, id);
  if ("error" in l) return l;
  if (l.shootOn === on) return refuse(`The shoot date is already ${on}. Nothing changed.`, 409);
  const r = await patch(kv, s, id, l, { shootOn: on }, {}, `Shoot date set to ${on}, Pacific.`);
  // `patchLead` leaves a date it does not take unset, with no word: say so rather than report it done.
  return "error" in r || r.lead.shootOn === on ? r : refuse("The desk did not take that date. Nothing changed.", 409);
}

export async function addNote(kv: KV, s: Sealer, id: string, text: unknown): Promise<Done> {
  const t = words(text);
  if (!t) return refuse("A note needs words.");
  if (t.length > NOTE_MAX) return refuse(`A note is ${NOTE_MAX} characters at most.`);
  const l = await open(kv, s, id);
  if ("error" in l) return l;
  const notes = l.notes ? `${l.notes}\n${t}` : t;
  if (notes.length > NOTES_MAX) return refuse(`The notes would pass ${NOTES_MAX} characters. Julian can trim them on the desk.`);
  return patch(kv, s, id, l, { notes }, { line: "note added", note: t }, `Note added to ${l.name}.`);
}

/** `due` "2027-01-08" or none. */
export async function addTask(kv: KV, s: Sealer, id: string, text: unknown, due?: unknown): Promise<Done> {
  const t = words(text);
  if (!t) return refuse("A task needs words.");
  if (t.length > TASK_MAX) return refuse(`A task is ${TASK_MAX} characters at most.`);
  if (due !== undefined && due !== "" && !(typeof due === "string" && DAY.test(due) && isShootOn(due) && inWindow(due, todayPT())))
    return refuse('Bad due day. Give it as "2027-01-08", or none.');
  const l = await open(kv, s, id);
  if ("error" in l) return l;
  if ((l.tasks ?? []).length >= TASKS_MAX) return refuse(`${TASKS_MAX} tasks at most on a lead.`);
  const task: Task = { id: `c${crypto.randomUUID().slice(0, 8)}`, text: t, ...(due ? { due: due as string } : {}) };
  return patch(kv, s, id, l, { tasks: [...(l.tasks ?? []), task] }, { line: `task added: ${t}`, task }, `Task added to ${l.name}.`);
}

/** `at` "2027-01-08T15:00", Pacific. One reminder a lead: one still ahead is his, and stays. */
export async function addReminder(kv: KV, s: Sealer, id: string, at: unknown, text: unknown, now = Date.now()): Promise<Done> {
  if (!(typeof at === "string" && /T/.test(at) && isShootOn(at))) return refuse('Bad time. Give it as "2027-01-08T15:00" (24 hours, Pacific).');
  const iso = shootIso(at);
  if (Date.parse(iso) <= now) return refuse("That time has passed.");
  if (!inWindow(at.slice(0, 10), todayPT(now))) return refuse("That is more than three years ahead.");
  const t = words(text);
  if (t.length > REMIND_MAX) return refuse(`A reminder's words are ${REMIND_MAX} characters at most.`);
  const l = await open(kv, s, id);
  if ("error" in l) return l;
  if (l.remind && Date.parse(l.remind.at) > now)
    return refuse(`${l.name} already has a reminder for ${l.remind.at}${l.remind.text ? ` (${l.remind.text})` : ""}. Julian can change it on the desk.`, 409);
  return patch(kv, s, id, l, { remind: { at: iso, text: t } }, {}, `Reminder set for ${at}, Pacific.`);
}

/** Claude's changes on this lead not yet undone, newest first. A deposit link from before `by` was kept says so in its words. */
function claudeLines(l: Lead): LeadEvent[] {
  const undone = new Set(l.events.flatMap((e) => (e.ref?.startsWith("undo:") ? [e.ref.slice(5)] : [])));
  const mine = (e: LeadEvent) => e.by === "claude" || (e.kind === "edit" && !!e.note?.startsWith("deposit link made by Claude"));
  return l.events.filter((e) => mine(e) && e.kind !== "drafted" && !e.ref?.startsWith("undo:") && !(e.ref && undone.has(e.ref))).reverse();
}

/**
 * Puts back Claude's newest change on this lead. Refused when Julian changed that field since, and when the newest is
 * one this can't take back (a deposit link, a quote): it never skips past it to an older one.
 */
export async function undoLast(kv: KV, s: Sealer, id: string): Promise<Done> {
  const l = await open(kv, s, id);
  if ("error" in l) return l;
  // Lines of one change share its ref: the newest line with an undo on it, or the newest line if it has none.
  const last = claudeLines(l)[0];
  if (!last) return refuse("Claude has made no change on this lead that is still standing.", 404);
  const u = last.undo;
  if (!u || !last.ref) return refuse(`Claude's newest change here is "${last.note ?? last.kind}", which this can't take back. Julian can on the desk.`, 409);
  const back: Lead = { ...l };
  // What it set, as the lead stands now: the change's own field must still be Claude's, else it is his now.
  const side: (keyof Lead)[] = ["stageAt", "outcomeAt", "flags", "abandoned"];
  const main = (Object.keys(u.now) as (keyof Lead)[]).filter((k) => !side.includes(k));
  for (const k of main) if (!same(l[k], u.now[k])) return refuse(`${String(k)} changed since Claude set it. Nothing was undone.`, 409);
  for (const k of UNDO_KEYS) if (k in u.now && same(l[k], u.now[k])) Object.assign(back, { [k]: u.was[k] ?? undefined });
  if (u.note !== undefined) {
    const n = l.notes ?? "";
    if (n !== u.note && !n.endsWith(`\n${u.note}`)) return refuse("The notes changed since Claude added to them. Nothing was undone.", 409);
    back.notes = n.slice(0, Math.max(0, n.length - u.note.length - 1)) || undefined;
  }
  if (u.task !== undefined) {
    const t = l.tasks?.find((x) => x.id === u.task!.id);
    if (!t || !same(t, u.task)) return refuse("That task was changed or ticked since. Nothing was undone.", 409);
    const rest = l.tasks!.filter((x) => x !== t);
    back.tasks = rest.length ? rest : undefined;
  }
  const at = new Date().toISOString();
  // "undid:<kind>:<note>": the timeline says it in the words of the line it took back.
  const ref = `undo:${last.ref}`;
  // The job's replay (`lib/leads/job.ts`) reads stage and outcome lines: a stage or outcome put back is logged as one.
  const moved: LeadEvent[] = [
    ...(back.stage !== l.stage ? [{ at, kind: "stage" as const, note: back.stage, by: "claude" as const, ref }] : []),
    ...(back.outcome !== l.outcome ? [{ at, kind: "outcome" as const, note: back.outcome ?? "", by: "claude" as const, ref }] : []),
  ];
  back.events = [...l.events, ...moved, { at, kind: "edit" as const, note: `undid:${last.kind}:${last.note ?? ""}`, by: "claude" as const, ref }].slice(-50);
  for (const k of Object.keys(back) as (keyof Lead)[]) if (back[k] === undefined) delete back[k];
  // Read again right before the write: anything written since, and the undo is asked again.
  const latest = await openLead(kv, s, id);
  if (latest === undefined) return refuse(UNOPENABLE, 500);
  if (!latest || (latest.rev ?? 0) !== (l.rev ?? 0)) return refuse(STALE, 409);
  return { lead: await writeLead(kv, s, id, back, l), did: `Undid Claude's ${last.kind} change${last.note ? ` (${last.note})` : ""}.` };
}
