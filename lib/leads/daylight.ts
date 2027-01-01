/* ── one line of time (the Leads desk's Today in Daylight) ────────
 * The sky over San Jose at any minute, and who waits and what is on put in the order it happened. Pure, no React.
 * The stops are Julian's pick of 2027-01-01, drawn for the day `lib/booking/sky.ts` is tuned on; `warp` moves any other day onto it.
 * ─────────────────────────────────────────────────────────────── */
import { pacific, warp } from "@/lib/booking/sky";
import type { ClearRow } from "@/lib/leads/clear-order";
import { dayLabel, isCall, plusDays, shootDay, ymdPT } from "@/lib/leads/lead-desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

/** Hour, then red, green, blue. */
const SKY = [
  [0, 12, 20, 44],
  [5.8, 20, 30, 62],
  [6.8, 92, 88, 122],
  [7.4, 226, 148, 98],
  [9, 222, 196, 158],
  [12, 148, 184, 208],
  [15, 176, 192, 196],
  [16.3, 232, 176, 104],
  [17, 224, 112, 72],
  [17.6, 134, 84, 112],
  [18.4, 48, 62, 112],
  [20, 26, 38, 80],
  [24, 12, 20, 44],
];
type Rgb = [number, number, number];

/** The sky at an instant. */
export function skyAt(ms: number): Rgb {
  const { ymd, hour } = pacific(ms);
  const h = Math.min(24, Math.max(0, warp(hour, ymd)));
  const i = Math.max(1, SKY.findIndex((s) => s[0] >= h));
  const [a, b] = [SKY[i - 1], SKY[i]];
  const k = (h - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((n) => Math.round(a[n] + (b[n] - a[n]) * k)) as Rgb;
}
const light = (c: Rgb) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Black or white, whichever reads better on a color: never under 4.5. */
export const inkOn = (c: Rgb) => ((light(c) + 0.05) / 0.05 > 1.05 / (light(c) + 0.05) ? "#000" : "#fff");

const NEAR = 50 * 60e3;
/** A chip at an instant: the sky 50 minutes either side at its ends, and the hour's own color flat behind the words. */
export function skyBand(ms: number) {
  const [a, b, c] = [ms - NEAR, ms, ms + NEAR].map((t) => `rgb(${skyAt(t).join(" ")})`);
  return { background: `linear-gradient(${a},${b} 25%,${b} 75%,${c})`, color: inkOn(skyAt(ms)) };
}

/** What a row's chip says. `ms`: a time, so it takes the sky, and is the words when there is no `top`; without one it is grey. */
export type Chip = { ms?: number; top?: string; sub?: string; late?: boolean };
/** Something with a day: a booking, his own time, a delivery, a reminder, a task. */
export type On = { key: string; day: string; ms: number; chip: Chip; title: string; text: string; lead?: string; late?: boolean };
export type Line = { kind: "who"; ms: number; chip: Chip; r: ClearRow } | ({ kind: "on" } & On);
export type Part = { day: string; lines: Line[] };

const noon = (ymd: string) => Date.parse(`${ymd}T12:00:00Z`);
const inDays = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Where someone waiting stands on the line. A bill or a task past its day goes by that day, not by their last mail. */
function place(r: ClearRow, at: number): { day: string; ms: number; chip: Chip } {
  const today = ymdPT(at);
  if (r.late) {
    // A bill's or a task's age is in days; a mail's may be in hours, and then its own day counts.
    const n = Math.max(1, / d$/.test(r.age) ? Number.parseInt(r.age, 10) : Math.round((noon(today) - noon(ymdPT(r.ms))) / DAY_MS));
    return { day: plusDays(today, -n), ms: at - n * DAY_MS, chip: { top: inDays(n), sub: "late", late: true } };
  }
  if (r.age === "today") return { day: today, ms: at, chip: { top: "Due" } };
  const day = ymdPT(r.ms);
  const ago = Math.round((noon(today) - noon(day)) / DAY_MS);
  // A time is when they wrote. His own step has none, only how long it has waited.
  if (r.l.mail?.in && ago < 2) return { day, ms: r.ms, chip: { ms: r.ms, ...(ago ? { sub: "yesterday" } : {}) } };
  return { day, ms: r.ms, chip: ago > 0 ? { top: inDays(ago), sub: "ago" } : { top: "To do" } };
}

/**
 * Who waits (`clearOrder`'s rows) and what is on, top to bottom as he reads it: before today, today up to now, the rest of today, the
 * days ahead. The ones going cold are apart, folded at the end.
 */
export function timeline(rows: ClearRow[], on: On[], at: number) {
  const today = ymdPT(at);
  const before: Line[] = [];
  const past: Line[] = [];
  const later: Line[] = [];
  const cold: Line[] = [];
  const ahead = new Map<string, Line[]>();
  for (const r of rows) {
    const { day, ...p } = place(r, at);
    (r.group === "Going cold" ? cold : day < today ? before : past).push({ kind: "who", ...p, r });
  }
  for (const o of on) {
    if (o.day < today) continue;
    const to = o.day > today ? (ahead.get(o.day) ?? ahead.set(o.day, []).get(o.day)!) : o.ms <= at ? past : later;
    to.push({ kind: "on", ...o });
  }
  const order = (xs: Line[]) => xs.sort((a, b) => a.ms - b.ms);
  cold.sort((a, b) => b.ms - a.ms);
  return {
    before: order(before),
    past: order(past),
    later: order(later),
    ahead: [...ahead].sort(([a], [b]) => a.localeCompare(b)).map(([day, lines]): Part => ({ day, lines: order(lines) })),
    cold,
  };
}

export type LeadLine = { l: LeadSummary; chip: Chip };
/** Every lead by the day of its shoot or call: none yet (`first` on top, then the latest word), coming up, and shot, the latest first.
    A call that is over leaves no date. A day he set with no hour has no sky. */
export function leadLines(leads: LeadSummary[], at: number, first: (l: LeadSummary) => boolean) {
  const today = ymdPT(at);
  const none: LeadSummary[] = [];
  const coming: (LeadLine & { ms: number })[] = [];
  const shot: (LeadLine & { ms: number })[] = [];
  for (const l of leads) {
    const shoot = shootDay(l);
    const iso = shoot ?? (isCall(l) ? l.when : undefined);
    const ms = iso ? Date.parse(iso) : Number.NaN;
    const ahead = ymdPT(ms || 0) >= today;
    if (!ms || (!shoot && !ahead)) none.push(l);
    else {
      const timed = !shoot || !l.shootOn || l.shootOn.includes("T");
      (ahead ? coming : shot).push({ l, ms, chip: { ...(timed ? { ms } : {}), top: dayLabel(iso!) } });
    }
  }
  none.sort((a, b) => Number(first(b)) - Number(first(a)) || b.lastAt.localeCompare(a.lastAt));
  return {
    none: none.map((l): LeadLine => ({ l, chip: { top: "No date" } })),
    coming: coming.sort((a, b) => a.ms - b.ms),
    shot: shot.sort((a, b) => b.ms - a.ms),
  };
}

/** The people in the order the line draws them, so a key moves to the next one on screen. */
export const byTime = (rows: ClearRow[], at: number) => {
  const t = timeline(rows, [], at);
  return [...t.before, ...t.past, ...t.cold].flatMap((x) => (x.kind === "who" ? [x.r] : []));
};
