import { clockLabel } from "@/lib/booking/clock";
import { pacific } from "@/lib/booking/sky";
import { fromIso, minutesOf, type PickedTime } from "@/components/booking/picker/parts";

/* What the Day, Week and Month views (`day-picker.tsx`) work out from the open times, with no React in it. */

/** The start in `list` nearest to `want` minutes; the earlier one when two are as near. */
export const nearest = (list: string[], want: number) =>
  list.reduce((a, b) => (Math.abs(minutesOf(b) - want) < Math.abs(minutesOf(a) - want) ? b : a));

/** How far the listed clock runs from San Jose's at a start, in minutes. */
const ahead = (start: string) => (minutesOf(start) - Math.round(pacific(Date.parse(start)).hour * 60) + 1440) % 1440;

/** Every hour the session is offered at, for the days on show: each hour keeps its place whichever day is open.
    `/api/slots` answers open times only, so the hours are the ones open on any day. Days on the other side of a clock
    change (a caller abroad) are left out, or each hour would be there twice. */
export function hourGrid(days: Record<string, string[]>, shown: string[]) {
  const on = new Set(shown.flatMap((k) => days[k] ?? []).map(ahead));
  const mins = new Set<number>();
  for (const list of Object.values(days)) if (list.length && on.has(ahead(list[0]))) for (const x of list) mins.add(minutesOf(x));
  return [...mins].sort((a, b) => a - b);
}

/** "10 AM", "10:45 AM". */
export const hourLabel = (min: number) => clockLabel(min).replace(":00", "");
/** "Thursday, December 24". */
export const longDay = (date: string) => fromIso(date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
export const shortWeekday = (date: string) => fromIso(date).toLocaleDateString("en-US", { weekday: "short" });
/** The heading's two parts: "Thu 24" and "10 AM". */
export const headParts = (p: PickedTime) => [`${shortWeekday(p.date)} ${fromIso(p.date).getDate()}`, hourLabel(p.min)] as const;

/** The months from `first` to `last` ("2026-12"), both in. */
export function monthsBetween(first: string, last: string) {
  const out: string[] = [];
  for (let [y, m] = first.split("-").map(Number); ; m === 12 ? (y++, (m = 1)) : m++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > last) return out;
    out.push(k);
  }
}
