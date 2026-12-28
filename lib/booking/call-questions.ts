import { asRecord } from "@/lib/json";
import { TZ } from "@/lib/time-zone";

/* ── what is asked before the free call ───────────────────────────
 * Kind of shoot, budget and when. The page (`components/booking/call-questions.tsx`) asks them and picks what comes
 * next; `parseBooking` (`lib/booking/engine.ts`) checks them against the same lists. No React and no DOM.
 * ─────────────────────────────────────────────────────────────── */

export const KINDS = ["Brand campaign", "Editorial", "Event", "Portraits", "Headshots", "Grad", "Cover art", "Wedding"] as const;
export type Kind = (typeof KINDS)[number];
/** The kinds with a set price, and the session each books online, so they need no call. */
export const PRICED: Partial<Record<Kind, "portraits" | "headshots" | "graduation">> = {
  Portraits: "portraits",
  Headshots: "headshots",
  Grad: "graduation",
};

/** The least a kind starts at, in dollars (Julian, 2026-12-22). A kind not here has no minimum. It only picks the page
    shown: the server never refuses a call over it. */
export const MINIMUM: Partial<Record<Kind, number>> = { "Brand campaign": 1200, Wedding: 1500, Event: 600 };

const run = (from: number, to: number, by: number) => Array.from({ length: (to - from) / by + 1 }, (_, i) => from + i * by);
/** The budget dial's stops, on every form that asks: by $100 to $2,000, by $500 to $10,000, by $1,000 to $20,000, by
    $2,500 to $50,000 and up. */
export const STOPS = [...run(500, 2000, 100), ...run(2500, 10000, 500), ...run(11000, 20000, 1000), ...run(22500, 50000, 2500)];
export const money = (n: number) => `$${n.toLocaleString("en-US")}${n === STOPS[STOPS.length - 1] ? "+" : ""}`;
export const NOT_SURE = "Not sure yet";
/** What the dial holds: dollars, "Not sure yet", or null until it is set. */
export type BudgetValue = number | typeof NOT_SURE | null;
/** The budget in words, as it is sent; "" until it is set. */
export const budgetSaid = (v: BudgetValue) => (typeof v === "number" ? money(v) : (v ?? ""));
/** The other way round. Anything the dial does not offer (an old range in a saved draft) is null. */
export const budgetOf = (said: unknown): BudgetValue => (said === NOT_SURE ? NOT_SURE : (STOPS.find((n) => money(n) === said) ?? null));
export const BUDGETS = [...STOPS.map(money), NOT_SURE];
/** The last stop until 2026-12-28, still sent by a page opened before then. */
const OLD_TOP = "$20,000+";

export const WHENS = ["This month", "Next month", "Later", "No date yet"] as const;
export type When = (typeof WHENS)[number];

/** `month`: this month as the page showed it ("2026-12"), so "Next month" keeps the name the visitor read. */
export type Answers = { kind: Kind; budget: string; when: When; month?: string };

/** Whether a budget (dollars, or null for "Not sure yet") reaches the kind's minimum. */
export const fits = (kind: Kind, budget: number | null) => budget === null || budget >= (MINIMUM[kind] ?? 0);

/** The answers a visitor sent, each kept only if it is one that was offered; undefined when none is. The month shown is
    kept within one of the server's own: a page left open longer, or anything else, falls back to its clock. */
export function parseAnswers(raw: unknown, now = Date.now()): Partial<Answers> | undefined {
  const a = asRecord(raw);
  const one = <T extends string>(v: unknown, list: readonly T[]) => list.find((x) => x === v);
  const kind = one(a.kind, KINDS);
  const budget = one(a.budget, [...BUDGETS, OLD_TOP]);
  const when = one(a.when, WHENS);
  const month =
    when &&
    one(
      a.month,
      [-1, 0, 1].map((n) => monthAfter(monthPT(now), n)),
    );
  return kind || budget || when
    ? { ...(kind ? { kind } : {}), ...(budget ? { budget } : {}), ...(when ? { when } : {}), ...(month ? { month } : {}) }
    : undefined;
}

/** This month in San Jose, "2026-12". */
export const monthPT = (now = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now).slice(0, 7);
/** The month `n` after `ym`, "2027-01". */
const monthAfter = (ym: string, n: number) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
/** The name of the month `n` after `ym`. */
export const monthName = (ym: string, n: number, month: "short" | "long" = "short") =>
  new Date(monthAfter(ym, n)).toLocaleDateString("en-US", { month, timeZone: "UTC" });

/** "Next month" with its name, since it is read later than it was said. */
function whenSaid(when: When, ym: string, month: "short" | "long") {
  const name = (n: number) => monthName(ym, n, month);
  return {
    "This month": `This month (${name(0)})`,
    "Next month": `Next month (${name(1)})`,
    Later: `Later (${name(2)} on)`,
    "No date yet": when,
  }[when];
}

/** The answers for the Inbox row and hello@'s alert. Never for the calendar event: the client is a guest on it. */
export const answersNote = (a: Partial<Answers>, now = Date.now()) =>
  [a.kind && `For: ${a.kind}`, a.budget && `Budget: ${a.budget}`, a.when && `When: ${whenSaid(a.when, a.month ?? monthPT(now), "long")}`]
    .filter(Boolean)
    .join("\n");

/** Between a call's session and its answers in the lead's timeline line. */
export const ANSWERS_SEP = " | ";
/** The same on one line, for the lead's timeline: "Brand campaign, $5,000, next month (Jan)". */
export const answersLine = (a: Partial<Answers>, now = Date.now()) =>
  [
    a.kind,
    a.budget === NOT_SURE ? "budget not sure yet" : a.budget,
    a.when && whenSaid(a.when, a.month ?? monthPT(now), "short").replace(/^./, (c) => c.toLowerCase()),
  ]
    .filter(Boolean)
    .join(", ");

/* "Write to me instead" on the page for a low budget: the answers go to the inquiry form in this tab's memory, never in the
   URL. A new tab or a reload starts the form empty. */
let handed: Answers | null = null;
export const handAnswers = (a: Answers) => void (handed = a);
export function takeAnswers() {
  const a = handed;
  handed = null;
  return a;
}
