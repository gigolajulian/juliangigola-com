/* ── where a job stands, on the lead page's overview ──────────────
 * The seven steps with their days, and the days of its month. From the record only: a day it does not hold is left out. Pure.
 * ─────────────────────────────────────────────────────────────── */
import { dayLabel, isCall, shootDay, ymdPT } from "@/lib/leads/lead-desk";
import { dueOf, isBilled, isOpen, isSettled } from "@/lib/leads/invoice";
import { rank, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { askState } from "@/lib/leads/deposit-ask";

export const ROAD_STEPS = ["Inquiry", "Quote", "Yes", "Contract", "Shoot", "Invoice", "Gallery"] as const;
export type RoadStep = { name: (typeof ROAD_STEPS)[number]; state: "done" | "at" | "next"; note: string };

/** The step he is on, 0 to 6, or 7 once delivered. */
function stepAt(l: Pick<Lead, "stage" | "contract">): number {
  const r = rank(l.stage);
  if (r < rank("Replied")) return 0;
  if (r < rank("Quoted")) return 1;
  if (r < rank("Confirmed")) return 2;
  if (r < rank("Shot")) return l.contract === "Signed" ? 4 : 3;
  if (r < rank("Invoiced")) return 5;
  return r < rank("Delivered") ? 6 : 7;
}

const newest = (at: (string | undefined)[]) => at.filter((x) => x !== undefined).sort().at(-1);

export function roadOf(l: Lead, log: LeadEvent[] = l.events, today = ymdPT()): RoadStep[] {
  const at = stepAt(l);
  // A paid link moves the lead with no stage event: its day is the Yes day. One still open is what Yes waits on.
  // Only this job's: paid after its quote (or its first word), so an old job's link doesn't date this one.
  const start = newest((l.quotes ?? []).filter((q) => !q.replacedBy && !q.canceledAt).map((q) => q.at)) ?? l.firstAt ?? "";
  const paid = (l.asks ?? []).flatMap((a) => (a.paidAt && a.paidAt >= start ? [a.paidAt] : [])).sort()[0];
  const open = (l.asks ?? []).filter((a) => askState(a, today) === "Waiting");
  const moved = (s: string) => log.findLast((e) => e.kind === "stage" && e.note === s)?.at;
  const shoot = shootDay(l);
  const day = (iso?: string) => (iso ? dayLabel(iso.length === 10 ? `${iso}T12:00:00` : iso) : undefined);
  const billed = (l.invoices ?? []).filter(isBilled);
  const when = [
    day(l.firstAt),
    day(newest((l.quotes ?? []).map((q) => q.sentAt)) ?? moved("Quoted")),
    day(l.quoteYes ?? log.findLast((e) => e.kind === "booking")?.at ?? ([paid, moved("Confirmed")].filter((x) => x !== undefined).sort()[0])),
    l.contract === "Signed" || l.contract === "Sent" ? l.contract : undefined,
    day(shoot),
    billed.length && billed.every(isSettled) ? "Paid" : day(newest(billed.map((i) => i.sentAt)) ?? moved("Invoiced")),
    day(moved("Delivered") ?? l.deliver?.due),
  ];
  return ROAD_STEPS.map((name, i) => {
    const state = i < at ? "done" : i === at ? "at" : "next";
    // A shoot or a delivery ahead has its day already; any other step ahead has none, whatever an older job left on the log.
    const ahead = name === "Shoot" || name === "Gallery" ? when[i] : undefined;
    const known = state === "done" ? (when[i] ?? (name === "Contract" ? "Not signed" : "Done")) : (ahead ?? (name === "Contract" && state === "at" ? when[i] : undefined));
    if (name === "Yes" && state !== "done" && open.length) return { name, state, note: open.some((a) => a.sentAt) ? "Deposit sent" : "Deposit waiting" };
    return { name, state, note: known ?? (state === "at" ? "Now" : "Not yet") };
  });
}

export type MonthDay = { day: string; kind: "shoot" | "due"; what: string };
/** The days this job has: the call or the shoot, and what is due. Oldest first. */
export function jobDays(l: Lead): MonthDay[] {
  const shoot = shootDay(l) ?? (isCall(l) ? l.when : undefined);
  const ymd = (iso: string) => (iso.length === 10 ? iso : ymdPT(Date.parse(iso)));
  const out: (MonthDay | undefined)[] = [
    shoot ? { day: ymd(shoot), kind: "shoot", what: isCall(l) ? "the call" : "the shoot" } : undefined,
    ...(l.invoices ?? []).filter(isOpen).map((i) => ({ day: dueOf(i), kind: "due" as const, what: `invoice ${i.no} due` })),
    l.deliver?.due ? { day: l.deliver.due, kind: "due", what: "photos due" } : undefined,
    ...(l.tasks ?? []).filter((t) => t.due && !t.doneAt).map((t) => ({ day: t.due!, kind: "due" as const, what: t.text })),
    l.remind ? { day: ymd(l.remind.at), kind: "due", what: l.remind.text || "reminder" } : undefined,
  ];
  return out.filter((x) => x !== undefined).sort((a, b) => a.day.localeCompare(b.day));
}

/** The month to show: the first with a day still to come, else the last there was. As "2027-01", or null with no days. */
export const monthOf = (days: MonthDay[], today: string): string | null =>
  (days.find((d) => d.day >= today) ?? days.at(-1))?.day.slice(0, 7) ?? null;
