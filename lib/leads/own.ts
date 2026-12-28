/* ── his own lists: what is on him and has no lead or gallery to live on ──
 * To do, pitches, costs, gear, renewals, what goes in the bag, the rates only he sees, and small settings. Pure model and checks, shared by the desk
 * and the route; storage is own-store.ts. A lead's own tasks stay on the lead (`Task` in leads.ts) and only show beside these.
 * ─────────────────────────────────────────────────────────────── */
import { isRecord } from "@/lib/json";

export const AREAS = ["Clients", "Money", "Photos", "Mine"] as const;
export type Area = (typeof AREAS)[number];
export const PITCH_STEPS = ["To write", "Waiting", "Answered", "Closed"] as const;
export type PitchStep = (typeof PITCH_STEPS)[number];
export const EVERY = ["once", "month", "year"] as const;
export type Every = (typeof EVERY)[number];

type Base = { id: string; /** When it was added, ISO. */ at: string };
export type Todo = Base & { text: string; due?: string; area: Area; doneAt?: string };
export type Pitch = Base & { who: string; what: string; step: PitchStep; /** The day to write, or to write again. */ next?: string; link?: string };
/** `amount` in cents. `miles`: driven for it, beside or in place of an amount. */
export type Cost = Base & { what: string; about?: string; amount: number; on: string; receipt?: true; miles?: number; /** The shoot it was for. */ lead?: string };
export type Gear = Base & { name: string; note?: string; /** Who has it, while it is lent. */ lent?: string };
export type Renewal = Base & { name: string; on: string; every: Every; amount?: number };
/** Packed for one shoot day: `packed` is that day, so the list is clean again for the next one. */
export type Bag = Base & { text: string; packed?: string };
/** Kept in touch with: this lead is not offered again before `until`. */
export type Touch = Base & { until: string };
/** The work after a shoot, by lead id: frames edited so far, files copied twice, shown on his own pages. */
export type Edit = Base & { edited?: number; backedUp?: true; posted?: true };
export type Setting = Base & { value: number };
/** A rate only he sees: here, sealed, and never in a file of the public repo. `price` and `deposit` in whole dollars.
    `reply`: a reply draft may quote it. Off until he turns it on. */
export type Rate = Base & { name: string; price: number; deposit?: number; photos?: string; length?: string; back?: string; reply?: true };

export type OwnKinds = { todo: Todo; pitch: Pitch; cost: Cost; gear: Gear; renewal: Renewal; bag: Bag; touch: Touch; edit: Edit; setting: Setting; rate: Rate };
export type OwnKind = keyof OwnKinds;

/** The most a reply draft is given of his rates, in characters. */
export const RATES_CHARS = 1500;
const rateLine = (r: Rate) => `${r.name}: $${r.price.toLocaleString("en-US")}${[r.length, r.photos].filter(Boolean).map((x) => `, ${x}`).join("")}.`;
/** The rates a reply draft is given: those with their switch on, whole lines only, until there is no room. */
export function forDrafts(rates: Rate[]) {
  let room = RATES_CHARS;
  return rates.filter((r) => r.reply && (room -= rateLine(r).length + 1) >= 0).map((r) => ({ id: r.id, line: rateLine(r) }));
}

/** YYYY-MM-DD, and a day that exists. */
export const isDay = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === v;
};
export const isOwnId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const day = (v: unknown) => (isDay(v) ? v : undefined);
const whole = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : undefined);
const oneOf = <T extends string>(list: readonly T[], v: unknown, or: T): T => (list as readonly unknown[]).includes(v) ? (v as T) : or;
const link = (v: unknown) => {
  const s = clip(v, 300);
  return /^https?:\/\/\S+$/i.test(s) ? s : undefined;
};
const MAX_CENTS = 100_000_000;
const MAX_DOLLARS = 1_000_000;

/** Each kind from what was sent: only known fields, inside their limits. A string is why it was refused. */
const CLEAN: { [K in OwnKind]: (x: Record<string, unknown>) => Omit<OwnKinds[K], keyof Base> | string } = {
  todo: (x) => {
    const text = clip(x.text, 200);
    return text ? { text, area: oneOf(AREAS, x.area, "Mine"), due: day(x.due), doneAt: clip(x.doneAt, 30) || undefined } : "Write what it is first.";
  },
  pitch: (x) => {
    const who = clip(x.who, 100);
    return who ? { who, what: clip(x.what, 200), step: oneOf(PITCH_STEPS, x.step, "To write"), next: day(x.next), link: link(x.link) } : "Who is it to?";
  },
  cost: (x) => {
    const what = clip(x.what, 100);
    const amount = whole(x.amount, MAX_CENTS);
    const miles = whole(x.miles, 100_000) || undefined;
    if (!what) return "What was it for?";
    if (amount === undefined || (!amount && !miles)) return "Add an amount or the miles.";
    if (!isDay(x.on)) return "Pick the day.";
    return { what, about: clip(x.about, 100) || undefined, amount, on: x.on, receipt: x.receipt === true || undefined, miles, lead: isOwnId(x.lead) ? x.lead : undefined };
  },
  gear: (x) => {
    const name = clip(x.name, 100);
    return name ? { name, note: clip(x.note, 200) || undefined, lent: clip(x.lent, 100) || undefined } : "Name it first.";
  },
  renewal: (x) => {
    const name = clip(x.name, 100);
    if (!name) return "Name it first.";
    if (!isDay(x.on)) return "Pick the day it renews.";
    return { name, on: x.on, every: oneOf(EVERY, x.every, "year"), amount: whole(x.amount, MAX_CENTS) || undefined };
  },
  bag: (x) => {
    const text = clip(x.text, 100);
    return text ? { text, packed: day(x.packed) } : "Name it first.";
  },
  touch: (x) => (isDay(x.until) ? { until: x.until } : "Pick a day."),
  edit: (x) => ({ edited: whole(x.edited, 9999), backedUp: x.backedUp === true || undefined, posted: x.posted === true || undefined }),
  setting: (x) => {
    const value = whole(x.value, MAX_CENTS);
    return value === undefined ? "Not a number." : { value };
  },
  rate: (x) => {
    const name = clip(x.name, 60);
    const price = whole(x.price, MAX_DOLLARS);
    const deposit = whole(x.deposit, MAX_DOLLARS) || undefined;
    if (!name) return "Name it first.";
    if (!price) return "Type a price above zero.";
    if (deposit && deposit > price) return "The deposit is more than the price.";
    return { name, price, deposit, photos: clip(x.photos, 60) || undefined, length: clip(x.length, 60) || undefined, back: clip(x.back, 60) || undefined, reply: x.reply === true || undefined };
  },
};
export const isOwnKind = (v: unknown): v is OwnKind => typeof v === "string" && Object.hasOwn(CLEAN, v);

export function cleanOwn<K extends OwnKind>(kind: K, v: unknown): OwnKinds[K] | { error: string } {
  if (!isRecord(v) || !isOwnId(v.id)) return { error: "Not an item." };
  const got = CLEAN[kind](v);
  if (typeof got === "string") return { error: got };
  const at = clip(v.at, 30);
  return JSON.parse(JSON.stringify({ id: v.id, at: Number.isNaN(Date.parse(at)) ? new Date().toISOString() : at, ...got })) as OwnKinds[K];
}

/** The next day it renews, on or after `today`: a month's 31st falls on a shorter month's last day. */
export function nextRenewal(r: Pick<Renewal, "on" | "every">, today: string): string {
  if (r.every === "once" || r.on >= today) return r.on;
  const [y, m, d] = r.on.split("-").map(Number);
  const step = r.every === "year" ? 12 : 1;
  const [ty, tm] = today.split("-").map(Number);
  for (let n = Math.max(0, Math.floor(((ty - y) * 12 + tm - m) / step) - 1); ; n++) {
    const first = new Date(Date.UTC(y, m - 1 + n * step, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const on = `${first.toISOString().slice(0, 8)}${String(Math.min(d, last)).padStart(2, "0")}`;
    if (on >= today) return on;
  }
}

/** What to put aside, before he sets his own: a sample share, never advice. */
export const TAX_SHARE = 25;
/** A month's money: what came in, what it cost, what is put aside, and what is left. `paid` in dollars, the rest in cents. */
export function kept(paid: number, costs: Pick<Cost, "amount" | "miles">[], share: number) {
  const income = Math.round(paid * 100);
  const spent = costs.reduce((n, c) => n + c.amount, 0);
  const aside = Math.max(0, Math.round(((income - spent) * share) / 100));
  return { income, spent, aside, left: income - spent - aside, miles: costs.reduce((n, c) => n + (c.miles ?? 0), 0) };
}

const cell = (v: string | number) => {
  const s = String(v);
  // A sheet runs a cell that starts with one of these as a formula.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
export const costsCsv = (costs: Cost[], names: ReadonlyMap<string, string> = new Map()) =>
  [
    ["Date", "What", "Details", "Shoot", "Amount", "Miles", "Receipt"],
    ...[...costs]
      .sort((a, b) => a.on.localeCompare(b.on))
      .map((c) => [c.on, c.what, c.about ?? "", (c.lead && names.get(c.lead)) || "", (c.amount / 100).toFixed(2), c.miles ?? "", c.receipt ? "Yes" : "No"]),
  ]
    .map((r) => r.map(cell).join(","))
    .join("\r\n");
