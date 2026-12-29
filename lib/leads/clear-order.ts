/* ── the order people are cleared in on Today ─────────────────────
 * Who is on the list and why is `yourMove`'s. Here they are put in the order he clears them: people who can still book, newest
 * first; then clients, unpaid bills on top; then the ones left too long. Pure, no React.
 * ─────────────────────────────────────────────────────────────── */
import { SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { reminderDue, ymdPT } from "@/lib/leads/lead-desk";
import { WON, type LeadSummary, type TaskRow } from "@/lib/leads/leads";
import { yourMove, type Bill, type MoveRow } from "@/lib/leads/your-move";
import { DAY_MS } from "@/lib/time-zone";

/** Days with nothing from him before someone who could book counts as going cold (Julian, 2026-12-28). Change it here only. */
export const COLD_DAYS = 14;
export const CLEAR_GROUPS = ["Can still book", "Clients and bills", "Going cold"] as const;
export type ClearGroup = (typeof CLEAR_GROUPS)[number];
/** The rule in one line, as Today says it. */
export const CLEAR_RULE = `Can still book first, newest on top. Then clients and late bills. Nothing from you in ${COLD_DAYS} days goes last.`;
/** `late`: a bill or a task past its day, never only an old mail. */
export type ClearRow = MoveRow & { group: ClearGroup; late: boolean; /** When the last word was. */ ms: number };

type Task = Pick<TaskRow, "lead" | "text" | "due"> & { late: boolean };

export function clearOrder(leads: LeadSummary[], due: { bills: Bill[]; tasks: Task[] }, at: number, held?: string): ClearRow[] {
  const today = ymdPT(at);
  const out: Record<ClearGroup, ClearRow[]> = { "Can still book": [], "Clients and bills": [], "Going cold": [] };
  // `due.bills` comes oldest due first, and stays so.
  const bill = (id?: string) => due.bills.findIndex((b) => b.lead === id);
  for (const r of yourMove(leads, due, at, held).flatMap(([, rows]) => rows)) {
    const ms = Date.parse(r.l.mail?.at ?? r.l.lastAt);
    const tasks = due.tasks.filter((t) => t.lead === r.l.id && t.due! <= today);
    const owes = bill(r.l.id) >= 0;
    const group: ClearGroup =
      owes || WON.includes(r.l.stage) ? "Clients and bills" : !tasks.length && !reminderDue(r.l) && at - ms >= COLD_DAYS * DAY_MS ? "Going cold" : "Can still book";
    out[group].push({ ...r, group, late: owes || tasks.some((t) => t.late), ms });
  }
  const newest = (a: { ms: number }, b: { ms: number }) => b.ms - a.ms;
  const last = (r: ClearRow) => (bill(r.l.id) + due.bills.length + 1) % (due.bills.length + 1);
  out["Clients and bills"].sort((a, b) => last(a) - last(b) || newest(a, b));
  out["Can still book"].sort(newest);
  out["Going cold"].sort(newest);
  return CLEAR_GROUPS.flatMap((g) => out[g]);
}

/** The words a lead's kind may use for each session with its own page; the first that matches. */
const KINDS: [RegExp, SessionSlug][] = [
  [/model test/, "model-test"],
  [/digital|polaroid/, "studio-digitals"],
  [/headshot/, "headshots"],
  [/graduat/, "graduation"],
  [/wedding|elopement/, "weddings"],
  [/portrait/, "portraits"],
];
/** The session that fits what they asked for, with its price today: his own quote wins. Null when the kind says no session. */
export function fitOf(l: Pick<LeadSummary, "kind" | "quote">): { name: string; price: number | null; photos?: string } | null {
  const slug = KINDS.find(([re]) => re.test(l.kind?.toLowerCase() ?? ""))?.[1];
  if (!slug) return null;
  const s = SESSIONS[slug];
  return { name: s.name, price: l.quote ?? s.from, photos: s.includes.find((x) => /^\d+.* photos$/.test(x)) };
}
