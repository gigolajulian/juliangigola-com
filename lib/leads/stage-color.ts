/* The desk in color: which of five colors a stage takes (lib/flags/deskcolor.ts). Pure, no React. */
import { isLate, listStage, type LeadSummary, type Stage } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

/** The five a card can be filtered by, and the desk's own stages in each. Lost has no card. */
export const STAGE_GROUPS = [
  ["Inquiry", ["Inquiry", "Replied", "Call booked"]],
  ["Quoted", ["Quoted"]],
  ["Confirmed", ["Confirmed"]],
  ["Shot", ["Shot", "Invoiced", "Selecting"]],
  ["Delivered", ["Delivered"]],
] as const satisfies readonly (readonly [string, readonly Stage[]])[];
export type StageGroup = (typeof STAGE_GROUPS)[number][0];

const OKLCH: Record<StageGroup, string> = {
  Inquiry: "oklch(.6 .12 250)",
  Quoted: "oklch(.6 .1 80)",
  Confirmed: "oklch(.6 .11 155)",
  Shot: "oklch(.6 .13 305)",
  Delivered: "oklch(.6 .08 200)",
};
const LATE = "oklch(.6 .15 25)";

export const stageGroup = (s: Stage): StageGroup | undefined => STAGE_GROUPS.find(([, in_]) => (in_ as readonly Stage[]).includes(s))?.[0];
/** A stage's color; grey for Lost. */
export const stageColor = (s: Stage) => {
  const g = stageGroup(s);
  return g ? OKLCH[g] : "oklch(.6 0 0)";
};
/** A lead's: its stage's, or red once it is late (a reply past its time, or `late`: an unpaid bill or a task past its day). */
export const leadColor = (l: LeadSummary, at: number, late = false) => (late || isLate(l, at) ? LATE : stageColor(listStage(l)));

/** Who is late by more than a reply: an unpaid bill past its day, or an open task past its own. */
export const lateLeads = (bills: { lead: string }[], tasks: { lead: string; due?: string; doneAt?: string }[], today: string) =>
  new Set([...bills.map((b) => b.lead), ...tasks.filter((t) => !t.doneAt && t.due && t.due < today).map((t) => t.lead)]);

/** The leads that get a card: Delivered for 30 days, as the board keeps it, and never one that is lost or put aside. */
export const carded = (l: LeadSummary, at: number) =>
  !l.archivedAt && !l.trashedAt && listStage(l) !== "Lost" && (l.stage !== "Delivered" || at - Date.parse(l.stageAt) < 30 * DAY_MS);
