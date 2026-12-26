import { clockLabel } from "@/lib/booking/clock";
import { localDayKey } from "@/components/booking/picker/dates";
import { fromIso, minutesOf, type PickedTime } from "@/components/booking/picker/parts";

/* What the Month picker (`day-picker.tsx`) works out from the open times, with no React in it. */

/** The start in `list` nearest to `want` minutes; the earlier one when two are as near. */
export const nearest = (list: string[], want: number) =>
  list.reduce((a, b) => (Math.abs(minutesOf(b) - want) < Math.abs(minutesOf(a) - want) ? b : a));

/** "10 AM", "10:45 AM". */
export const hourLabel = (min: number) => clockLabel(min).replace(":00", "");
/** "Thursday, December 24". */
export const longDay = (date: string) => fromIso(date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
export const shortWeekday = (date: string) => fromIso(date).toLocaleDateString("en-US", { weekday: "short" });
/** "Thu, Dec 24, 10 AM", as Continue says it. */
export const pickLabel = (p: PickedTime) =>
  `${fromIso(p.date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, ${hourLabel(p.min)}`;

/** The months from `first` to `last` ("2026-12"), both in. */
export function monthsBetween(first: string, last: string) {
  const out: string[] = [];
  for (let [y, m] = first.split("-").map(Number); ; m === 12 ? (y++, (m = 1)) : m++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > last) return out;
    out.push(k);
  }
}

/** The Sunday a week of `monthWeeks` starts on, blanks or not. */
export function sundayOf(week: string[]) {
  const i = week.findIndex(Boolean);
  const d = fromIso(week[i]);
  d.setDate(d.getDate() - i);
  return localDayKey(d);
}

/** A month as weeks of day keys, Sunday first as in the approved mock (the older calendars run Monday first), "" for a
    blank. The month `today` is in starts at this week and runs on into the next month, five weeks at least. */
export function monthWeeks(ym: string, today: string) {
  const [y, m] = ym.split("-").map(Number);
  const lead = new Date(y, m - 1, 1).getDay();
  const len = new Date(y, m, 0).getDate();
  const first = today.startsWith(ym);
  const gone = first ? Math.floor((lead + +today.slice(8) - 1) / 7) : 0;
  const rows = Math.max(first ? 5 : 0, Math.ceil((lead + len) / 7) - gone);
  return Array.from({ length: rows }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => {
      const d = (gone + w) * 7 + i + 1 - lead;
      return d < 1 || (d > len && !first) ? "" : localDayKey(new Date(y, m - 1, d));
    }),
  );
}
