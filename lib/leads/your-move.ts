/* ── Your move, by time (lib/flags/leadlook.ts) ───────────────────
 * Who is on it is `needsMe`, what is late `isLate`, and the reason `nextStep`, as on the desk's own queue; an overdue invoice and
 * a task due today or late put their lead on it too, once. Here they are only grouped by when they last wrote. Pure, no React.
 * ─────────────────────────────────────────────────────────────── */
import { balance, dueOf, usdTrim, type Invoice } from "@/lib/leads/invoice";
import { ago, isSetAside, isSnoozed, needsMe, nextStep, plusDays, stageWord, ymdPT } from "@/lib/leads/lead-desk";
import { HIT_UP, isClosed, isLate, type LeadSummary, type TaskRow } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

export const MOVE_GROUPS = ["Late", "Last hour", "Today", "Yesterday", "Older"] as const;
export type MoveGroup = (typeof MOVE_GROUPS)[number];
export type MoveRow = { l: LeadSummary; reason: string; age: string };

/** Unpaid past its due date, and the lead it is on. */
export type Bill = Pick<Invoice, "date" | "b" | "lines" | "paid" | "payments"> & { lead: string };
type Due = Pick<TaskRow, "lead" | "text" | "due"> & { late: boolean };

const noon = (ymd: string) => Date.parse(`${ymd}T12:00:00Z`);

/** `held`: the lead open beside the list, which stays on it after a read or a reply, until it is put off or he picks another. */
export function yourMove(leads: LeadSummary[], due: { bills?: Bill[]; tasks?: Due[] }, at: number, held?: string): [MoveGroup, MoveRow[]][] {
  const today = ymdPT(at);
  const yesterday = plusDays(today, -1);
  const days = (ymd: string) => `${Math.round((noon(today) - noon(ymd)) / DAY_MS)} d`;
  const out = new Map<MoveGroup, (MoveRow & { ms: number })[]>(MOVE_GROUPS.map((g) => [g, []]));

  for (const l of leads) {
    const quiet = isSnoozed(l);
    const bills = quiet ? [] : (due.bills ?? []).filter((b) => b.lead === l.id);
    // The oldest first: it is the one that says how late.
    const task = quiet
      ? undefined
      : (due.tasks ?? []).filter((t) => t.lead === l.id && t.due! <= today).sort((a, b) => a.due!.localeCompare(b.due!))[0];
    const stays = l.id === held && !quiet && !isSetAside(l) && !isClosed(l);
    const mine = needsMe(l);
    if (!mine && !bills.length && !task && !stays) continue;

    if (bills.length) {
      const day = bills.map(dueOf).sort()[0];
      const reason = `${usdTrim(bills.reduce((n, b) => n + balance(b), 0))} is late`;
      out.get("Late")!.push({ l, reason, age: days(day), ms: noon(day) });
      continue;
    }
    const step = mine ? nextStep(l) : null;
    const late = isLate(l, at);
    if (task && !late && (task.late || !step)) {
      out.get(task.late ? "Late" : "Today")!.push({ l, reason: task.text, age: task.late ? days(task.due!) : "today", ms: task.late ? noon(task.due!) : at });
      continue;
    }
    const wrote = l.mail?.at ?? l.lastAt;
    const ms = Date.parse(wrote);
    const reason =
      step === HIT_UP
        ? `Hit them up: day ${Math.floor((at - Date.parse(l.quiet?.from ?? l.stageAt)) / DAY_MS)}, no answer`
        : step === "Reply" && l.mail?.in && l.snippet
          ? `Reply: ${l.snippet}`
          : (step ?? (l.unread ? `New, ${stageWord(l).toLowerCase()}` : "Waiting on them"));
    const day = ymdPT(ms);
    const group: MoveGroup = late ? "Late" : at - ms < 3600e3 ? "Last hour" : day >= today ? "Today" : day === yesterday ? "Yesterday" : "Older";
    out.get(group)!.push({ l, reason, age: ago(wrote), ms });
  }
  // Late: the longest wait first. The rest: newest first.
  return [...out]
    .filter(([, rows]) => rows.length)
    .map(([g, rows]) => [g, rows.sort((a, b) => (g === "Late" ? a.ms - b.ms : b.ms - a.ms)).map(({ l, reason, age }) => ({ l, reason, age }))]);
}
