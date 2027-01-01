import type { Busy, Ev, Month } from "@/components/leads/calendar";
import { EVENTS, windowOn, type Hours, type Window } from "@/lib/booking/rules";
import { instantIn, startsFor } from "@/lib/booking/slots";
import type { LeadSummary } from "@/lib/leads/leads";
import { shootIso } from "@/lib/leads/shoot-day";
import { DAY_MS, TZ } from "@/lib/time-zone";
import { byCodeUnit, pad } from "@/lib/utils";

/* The desk calendar's day and minute maths, all in Pacific whatever the machine's zone. No React, no network. */

/** The hours every grid shows; a day with something earlier or later widens it (`bounds`). */
const FIRST = 480;
const LAST = 1320;
export const WHOLE = 1440;

/** Shoot and call are clients' bookings, block is his own time, other is anything he reads but does not edit here. */
export type Kind = "shoot" | "call" | "block" | "other";
/** One thing on one day. A run of days is one Item per day, all with the same `id`. */
export type Item = {
  id: string;
  kind: Kind;
  day: string;
  /** Minutes after midnight. */
  s: number;
  e: number;
  allDay: boolean;
  title: string;
  sub: string;
  lead?: LeadSummary;
  /** Clients can still book over it: marked free, or a shoot date set by hand, which the site never sees. */
  free: boolean;
};
/** His own blocked time, as the block call takes it. A timed one is a single day. */
export type Draft = { from: string; to: string; s: number; e: number; allDay: boolean; note: string };

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
/** The Pacific day and the minutes on its clock. */
export function clockOf(ms: number) {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
export const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
export const monday = (day: string) => plus(day, -((weekday(day) + 6) % 7));
export const instant = (day: string, min: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return instantIn(y, m, d, min);
};
export const weekOf = (day: string) => Array.from({ length: 7 }, (_, i) => plus(monday(day), i));
/** Whole weeks, Monday first, that hold `day`'s month. */
export function monthOf(day: string) {
  const out: string[] = [];
  for (let d = monday(`${day.slice(0, 7)}-01`); d.slice(0, 7) <= day.slice(0, 7) || weekday(d) !== 1; d = plus(d, 1)) out.push(d);
  return out;
}
/** The first of the month `n` months from `day`'s. */
export const monthStep = (day: string, n: number) => {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};

/* Words */
const words = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o });
  return (day: string) => f.format(new Date(`${day}T00:00:00Z`));
};
export const shortDay = words({ weekday: "short" });
export const fullDay = words({ weekday: "short", month: "short", day: "numeric" });
export const monthDay = words({ month: "short", day: "numeric" });
export const shortMonth = words({ month: "short", year: "numeric" });
export const monthYear = words({ month: "long", year: "numeric" });
export const dateNo = (day: string) => +day.slice(8);
/** 600 is "10 AM", 1035 is "5:15 PM". */
export const tm = (m: number) =>
  `${(Math.floor(m / 60) + 11) % 12 + 1}${m % 60 ? `:${pad(m % 60)}` : ""} ${Math.floor(m / 60) % 24 < 12 ? "AM" : "PM"}`;
/** "10 to 11 AM", or "11 AM to 1 PM" across noon. */
export const span = (a: number, b: number) => (tm(a).slice(-2) === tm(b).slice(-2) ? `${tm(a).slice(0, -3)} to ${tm(b)}` : `${tm(a)} to ${tm(b)}`);
export const weekTitle = (days: string[]) =>
  `${monthDay(days[0])} to ${days[0].slice(0, 7) === days[6].slice(0, 7) ? dateNo(days[6]) : monthDay(days[6])}`;

/** Each day `[start, end)` touches, with the minutes it takes there. */
export function perDay(start: string, end: string) {
  const a = clockOf(Date.parse(start));
  const z = clockOf(Date.parse(end));
  const out: { day: string; s: number; e: number }[] = [];
  for (let day = a.day; day <= z.day; day = plus(day, 1)) {
    const s = day === a.day ? a.min : 0;
    const e = day === z.day ? z.min : WHOLE;
    if (e > s || a.day === z.day) out.push({ day, s, e: Math.max(e, s) });
  }
  return out;
}

const NOTE = /^Blocked(?:: )?/;
const ruleOf = (title: string) => Object.values(EVENTS).find((r) => title.startsWith(`${r.title}: `));
/** The minute an instant falls in: a lead's time and its calendar event are the same one. */
const slot = (iso: string) => Math.round(Date.parse(iso) / 6e4);

/**
 * Everything on the calendar as one list, all day first, then by time. A lead's booking and its calendar event are the same
 * thing: the event gives the length and the kind, the lead gives the name and opens. A lead's time with no event still shows.
 * A shoot date set by hand has no event, so it hides none; it can stand beside the same lead's call.
 */
export function itemsOf(month: Month | null, leads: LeadSummary[]): Item[] {
  const out: Item[] = [];
  const events = month?.events ?? [];
  const taken = new Set<string>();
  const add = (x: Omit<Item, "day" | "s" | "e">, start: string, end: string) => {
    for (const p of perDay(start, end)) out.push({ ...x, ...p, allDay: x.allDay || (p.s === 0 && p.e === WHOLE) });
  };
  for (const l of leads) {
    if (l.shootOn) {
      const at = shootIso(l.shootOn);
      const allDay = !l.shootOn.includes("T");
      const sub = [l.kind, "date set by you"].filter(Boolean).join(", ");
      const end = new Date(Date.parse(at) + 60 * 6e4).toISOString();
      add({ id: `hand:${l.id ?? l.email}`, kind: "shoot", allDay, title: l.name || l.email, sub, lead: l, free: true }, at, end);
    }
    if (!l.when) continue;
    const same = events.filter((e) => !e.allDay && !e.block && !taken.has(e.id) && slot(e.start) === slot(l.when!));
    const ev = same.find((e) => e.booking && l.name && e.title.endsWith(`: ${l.name}`)) ?? same.find((e) => e.booking) ?? same[0];
    if (ev) taken.add(ev.id);
    const rule = ev && ruleOf(ev.title);
    const call = rule ? !!rule.call : l.stage === "Call booked";
    const end = ev?.end ?? new Date(Date.parse(l.when) + (call ? 15 : 60) * 6e4).toISOString();
    const base = { id: `lead:${l.id ?? l.email}`, allDay: false, title: l.name || l.email, lead: l, free: false };
    add({ ...base, kind: call ? "call" : "shoot", sub: rule?.title ?? l.kind ?? "" }, l.when, end);
  }
  for (const e of events) {
    if (taken.has(e.id)) continue;
    const rule = e.booking ? ruleOf(e.title) : undefined;
    const base = { id: e.id, allDay: e.allDay, free: e.free };
    if (e.block) add({ ...base, kind: "block", title: e.title.replace(NOTE, "") || "Blocked", sub: "" }, e.start, e.end);
    else if (e.booking)
      add({ ...base, kind: rule?.call ? "call" : "shoot", title: rule ? e.title.slice(rule.title.length + 2) : e.title, sub: rule?.title ?? "" }, e.start, e.end);
    else add({ ...base, kind: "other", title: e.title, sub: e.free ? "Marked free on hello@" : "On hello@" }, e.start, e.end);
  }
  (month?.busy ?? []).forEach((b: Busy, i) =>
    add({ id: `busy:${i}`, kind: "other", allDay: false, title: b.label, sub: "Busy", free: false }, b.start, b.end),
  );
  return out.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.s - b.s || b.e - a.e);
}

/** Portraits starts a client can still pick, by day, by the booking page's own rule. */
export function startsByDay(month: Month, hours: Hours, days: string[], now: number): Record<string, number> {
  const busy = [...month.events.filter((e) => !e.free), ...month.busy].map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
  const out: Record<string, number> = Object.fromEntries(days.map((d) => [d, 0]));
  for (const s of startsFor(EVENTS.portraits, busy, instant(days[0], 0), instant(plus(days[days.length - 1], 1), 0), now, hours)) out[clockOf(s).day]++;
  return out;
}

export const openOn = (hours: Hours, day: string) => windowOn(hours, day, weekday(day));

/** The first and last hour a grid has to draw to hold every timed thing and every open window. */
export function bounds(items: { s: number; e: number; allDay?: boolean }[], windows: (Window | null)[]): [number, number] {
  const timed = items.filter((i) => !i.allDay);
  const open = windows.filter((w) => w !== null);
  const a = Math.min(FIRST, ...timed.map((i) => i.s), ...open.map((w) => w[0]));
  const z = Math.max(LAST, ...timed.map((i) => i.e), ...open.map((w) => w[1]));
  return [Math.floor(a / 60) * 60, Math.min(WHOLE, Math.ceil(z / 60) * 60)];
}

/** Side by side places for things that overlap: `lane` of `of`, for one day's timed items in time order. */
export function lanes(items: Item[]): { item: Item; lane: number; of: number }[] {
  const out: { item: Item; lane: number; of: number }[] = [];
  let group: typeof out = [];
  let ends: number[] = [];
  const close = () => {
    for (const g of group) g.of = ends.length;
    out.push(...group);
    group = [];
    ends = [];
  };
  for (const item of items) {
    if (ends.length && ends.every((e) => e <= item.s)) close();
    const free = ends.findIndex((e) => e <= item.s);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = Math.max(item.e, item.s + 15);
    group.push({ item, lane, of: 1 });
  }
  close();
  return out;
}

export const snap = (m: number, step: number) => Math.round(m / step) * step;
export const clamp = (m: number, a: number, z: number) => Math.max(a, Math.min(z, m));

/* Blocks */
const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
/** The body /api/calendar takes for a block. Its last minute is 11:59 PM: a block is one day. */
export const blockBody = (d: Draft) => ({
  block: {
    from: d.from,
    to: d.allDay ? d.to : d.from,
    ...(d.allDay ? {} : { start: hhmm(d.s), end: hhmm(Math.min(d.e, WHOLE - 1)) }),
    ...(d.note ? { note: d.note } : {}),
  },
});
/** A block's event as a Draft, or null for one this page cannot write back: timed, but over midnight (made in Google). */
export function draftOf(ev: Ev): Draft | null {
  const on = perDay(ev.start, ev.end);
  if (!ev.block || !on.length || (!ev.allDay && on.length > 1)) return null;
  const note = ev.title.replace(NOTE, "");
  return { from: on[0].day, to: on[on.length - 1].day, s: on[0].s, e: on[0].e, allDay: ev.allDay, note };
}
/** The event a Draft becomes, to draw it before the calendar answers. */
export const eventOf = (id: string, d: Draft): Ev => ({
  id,
  title: d.note ? `Blocked: ${d.note}` : "Blocked",
  start: new Date(instant(d.from, d.allDay ? 0 : d.s)).toISOString(),
  end: new Date(d.allDay ? instant(plus(d.to, 1), 0) : instant(d.from, d.e)).toISOString(),
  allDay: d.allDay,
  block: true,
  booking: false,
  free: false,
});
export const draftWhen = (d: Draft) =>
  d.allDay ? (d.from === d.to ? fullDay(d.from) : `${fullDay(d.from)} to ${fullDay(d.to)}`) : `${fullDay(d.from)}, ${span(d.s, d.e)}`;

/** The dates that differ from the week, soonest first. */
export const singleDates = (h: Hours, today: string) =>
  Object.entries(h.days ?? {})
    .filter(([d]) => d >= today)
    .sort(([a], [b]) => byCodeUnit(a, b));
