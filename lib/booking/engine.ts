import {
  BOOKING_FEE,
  DEFAULT_HOURS,
  EVENTS,
  HEADS_UP_HOURS,
  MAX_MOVES,
  MINI_MOVES,
  MOVE_HOURS,
  REFUND_HOURS,
  type Booking,
  type Hours,
} from "@/lib/booking/rules";
import { TZ, DAY_MS } from "@/lib/time-zone";
import { googleApi } from "@/lib/google";
import { bookingEnquiry, enquiryKey } from "@/lib/leads/enquiry";
import { putEnquiry } from "@/lib/leads/inbox-store";
import { sealerFor } from "@/lib/seal";
import { photoCount } from "@/lib/proofs/extra-photo";
import { looksLikeEmail } from "@/lib/utils";
import { cleanTag, isSource, type Source } from "@/lib/analytics/source";
import { bookingSource } from "@/lib/leads/source";
import { priceBehind, takesDeposit, LEGACY_DEPOSIT } from "@/lib/leads/deposit-terms";
import { recordLead, type LeadStore } from "@/lib/leads/lead-store";
import { priceOfEvent } from "@/lib/booking/catalog";
import { ANSWERS_SEP, answersLine, answersNote, parseAnswers, type Answers } from "@/lib/booking/call-questions";
import { extrasAt, extrasTotal, extraMinutes, owedOn, plusTravel, promises, ruleFor } from "@/lib/booking/extras";
import { miniOf } from "@/lib/booking/minis";
import { clashes, openNow, type Busy, type HoursKV } from "@/lib/booking/slots";
import { statusOf } from "@/lib/http";
import { asRecord } from "@/lib/json";
import { lockOp, type LockEnv } from "@/lib/lock/client";
import { markWaiting } from "@/lib/booking/waitlist";
import type { Store } from "@/lib/lock/store";

const MINUTE_MS = 6e4;
const HOUR_MS = 36e5;

/* ── the site's own booking engine ────────────────────────────────
 * One Durable Object (`worker/booking-lock.ts`) runs every booking through
 * here one at a time: recheck hello@'s free/busy, insert the event,
 * keep the record. Two tabs on one slot: the second finds it busy.
 * KV could not do this, it is eventually consistent and has no lock.
 *
 * Google Calendar holds the time; the record (DO storage) holds what the
 * site needs after: the event id, the deposit, the reminder sent. The
 * event goes in with `sendUpdates=none`, so the only mail the client gets
 * is the site's own (`lib/booking/confirm.ts`).
 * ─────────────────────────────────────────────────────────────── */

export type BookingRecord = {
  /** Ours, in links: 16 url-safe characters. */
  id: string;
  eventId: string;
  slug: string;
  session: string;
  call?: boolean;
  /** ISO, UTC. */
  start: string;
  end: string;
  /** The start first booked; a reschedule never changes it (the refund rule reads it). */
  firstStart?: string;
  /** Times the client has moved it (`MAX_MOVES`). Unset on a record from before 2026-11-16: counted as none. */
  moves?: number;
  /** The percent kept on an early cancel (`BOOKING_FEE`). Unset on a booking made before the fee: a full refund then. */
  fee?: number;
  /** When the heads-up mail went out (`dueHeadsUp`). */
  headsUp?: string;
  timeZone: string;
  name: string;
  email: string;
  phone?: string;
  /** The address for a shoot, or the Meet link for a video call. */
  where?: string;
  notes?: string;
  /** The extras picked (`lib/booking/extras.ts`): more time is already in `end`. */
  extras?: string;
  /** The session's price and its extras when it was booked, in dollars. Unset for a quote, a mini, and before 2026-12-28. */
  total?: number;
  via?: CallVia;
  /** What they answered before a free call. Only Julian reads it: never in `notes`, which the event shows its guest. */
  answers?: Partial<Answers>;
  /** The visit's first-touch bucket. */
  source?: Source;
  /** The site behind an "other" visit ("chatgpt.com"). */
  cameFrom?: string;
  /** The deposit's PaymentIntent. */
  intent?: string;
  /** What the deposit was, in dollars. Unset on a record made before 2026-11-15: $100 then (`depositPaid`). */
  deposit?: number;
  /** The whole session was paid, by a gift code (`deposit` is then the full price): no balance is due on the day. */
  paidInFull?: "gift";
  at: string;
  reminded?: string;
  /** When a reminder or heads-up send failed (`markMissed`): the next hour tries once more. */
  remindFailed?: string;
  headsFailed?: string;
  cancelled?: string;
};

// Stripe caps a metadata value at 500 characters.
const cap = (s: unknown, n = 500) => (typeof s === "string" ? s.trim().slice(0, n) : "");
/** One line, control characters out: a name or phone goes into mail headers (to-name, alert subject), so a typed newline must not. */
const line = (s: unknown, n: number) => cap(typeof s === "string" ? s.replace(/[\x00-\x1f\x7f]+/g, " ") : s, n);

/** The visitor's booking, checked, or the reason it is not one. `call`: a free call (`app/api/book`), not a paid session. */
export type Parsed = { ok: true; booking: Booking & CallExtra } | { ok: false; reason: string };
export function parseBooking(raw: unknown, call = false): Parsed {
  const b = asRecord(raw);
  const slug = cap(b.slug);
  if (call ? !EVENTS[slug]?.call : !takesDeposit(slug)) return { ok: false, reason: call ? "Not a call." : "Not a paid session." };
  const start = cap(b.start);
  const t = Date.parse(start);
  if (!start || isNaN(t) || t < Date.now()) return { ok: false, reason: "Pick a time." };
  const timeZone = cap(b.timeZone, 64);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    return { ok: false, reason: "Unknown time zone." };
  }
  const name = line(b.name, 120);
  const email = cap(b.email, 200);
  if (!name) return { ok: false, reason: "Add your name." };
  if (!looksLikeEmail(email)) return { ok: false, reason: "That email does not look right." };
  const booking: Booking = {
    slug,
    start: new Date(t).toISOString(),
    timeZone,
    name,
    email,
    phone: line(b.phone, 20) || undefined,
    // A mini is at its own studio: the place is fixed, never typed.
    where: miniOf(slug)?.place ?? (cap(b.where) || undefined),
    notes: cap(b.notes) || undefined,
    source: isSource(b.source) ? b.source : undefined,
  };
  if (booking.source === "other" && cleanTag(b.cameFrom)) booking.cameFrom = cleanTag(b.cameFrom);
  const extras = call ? "" : extrasAt(slug, b.extras, booking.where);
  if (extras) booking.extras = extras;
  // A free call also says how it is held; anything else there is no choice. It has no place (the picker never asks,
  // `slots` answers where: false), so none is kept: a stranger's text never reaches the client's mail as "Where".
  if (call) {
    const answers = parseAnswers(b.answers);
    return {
      ok: true,
      booking: {
        ...booking,
        where: undefined,
        via: b.via === "Phone" || b.via === "Video" ? b.via : undefined,
        ...(answers ? { answers } : {}),
      },
    };
  }
  return { ok: true, booking };
}

/** How a free call is held: by video on its Meet link, or I ring the number. */
export type CallVia = "Phone" | "Video";
/** What only a free call carries: how it is held, and what was asked before it (`lib/booking/call-questions.ts`). */
export type CallExtra = { via?: CallVia; answers?: Partial<Answers> };
/** `at`: when a deposit's intent was made (ms). The notice rule counts from it, so paying a minute after picking the
    earliest slot still books; held to the last hour, so an old intent cannot reach back further. */
export type BookInput = Booking &
  CallExtra & {
    intent?: string;
    deposit?: number;
    /** The session and its extras in dollars as they were when the card was opened, from the intent (`intentForm`). */
    total?: number;
    /** Set by the gift lock op from the gift itself (`giftBookOwn`). */
    paidInFull?: "gift";
    at?: number;
    hold?: string;
  };
export const NOTICE_GRACE_MS = 3600e3;
/** What a booking's deposit was, in dollars: as stored, or the $100 every earlier one paid. Nothing if it took none. */
export const depositPaid = (r: { intent?: string; deposit?: number }) => (r.intent ? (r.deposit ?? LEGACY_DEPOSIT) : undefined);
export type BookResult = { ok: true; record: BookingRecord } | { ok: false; reason: "taken" | "unknown" };

const recKey = (id: string) => `b:${id}`;
const intentKey = (intent: string) => `i:${intent}`;
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

/** What the client's page may show: no email, no phone, no deposit id. */
export const clientView = (r: BookingRecord) => ({
  id: r.id,
  slug: r.slug,
  session: r.session,
  start: r.start,
  end: r.end,
  firstStart: r.firstStart,
  where: r.where,
  moves: r.moves ?? 0,
  fee: r.fee,
  paid: !!r.intent,
  // paid with a gift code: a cancel restores the code, nothing goes to a card (deposit.ts `cancelGiftBooking`)
  ...(r.intent?.startsWith("gift:") ? { gift: true } : {}),
  deposit: depositPaid(r),
  // moved, it needs a time with room for its longer extra
  ...(extraMinutes(r.slug, r.extras) ? { long: true } : {}),
  // A mini was paid in full: the screens say "payment", not "deposit".
  ...(miniOf(r.slug) ? { full: true } : {}),
  cancelled: !!r.cancelled,
});

/** The record by its id. */
export const findBooking = (store: Store, id: string) => store.get<BookingRecord>(recKey(id));
export const saveBooking = (store: Store, r: BookingRecord) => store.put(recKey(r.id), r);
/** Today's date in Julian's zone, "2026-11-24": the hours drop the dates before it. */
export const todayPT = (now = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
/** Julian's hours as set from the lead desk, or the defaults. Dates before today are dropped: they can never be booked again. */
export const readHours = async (store: Store, now = Date.now()): Promise<Hours> => {
  const h = (await store.get<Hours>("hours")) ?? DEFAULT_HOURS;
  if (!h.days) return h;
  const today = todayPT(now);
  return { ...h, days: Object.fromEntries(Object.entries(h.days).filter(([d]) => d >= today)) };
};
export const writeHours = (store: Store, h: Hours) => store.put("hours", h);
export const allBookings = async (store: Store) => [...(await store.list<BookingRecord>({ prefix: "b:" })).values()];

/** The event's text on hello@'s calendar: everything Julian needs at a glance. */
function description(b: BookInput, id: string, total?: number) {
  const { added, due } = owedOn({ ...b, total, deposit: depositPaid(b) });
  return [
    `${b.name} <${b.email}>`,
    b.phone && `Phone: ${b.phone}`,
    b.via && `Call: ${b.via === "Phone" ? `ring ${b.phone ?? ""}`.trim() : "video"}`,
    b.where && `Where: ${b.where}`,
    added && `Extras: ${added.join(", ")}`,
    b.notes && `\n${b.notes}`,
    b.intent && `\n${b.paidInFull ? "Paid in full by gift" : "Deposit paid on the site"}: $${depositPaid(b)} (ref ${b.intent}).`,
    due != null && due > 0 && `Due after the shoot: $${due}${plusTravel(b.where)}.`,
    `\nBooked on juliangigola.com, booking ${id}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The booking a deposit's intent already made, if any. */
export const bookingByIntent = async (store: Store, intent: string) => {
  const id = await store.get<string>(intentKey(intent));
  return (id && (await findBooking(store, id))) || null;
};

/* ── holds: a paid time kept while its client pays ─────────────────
 * POST /api/deposit takes one before it makes the PaymentIntent, and its id
 * rides on the intent's metadata (`hold`). While it lasts every other
 * booking, deposit, move and the picker see the time as busy; the webhook's
 * booking passes the id, so that one payment still books it and the hold
 * ends there. A declined or cancelled payment (the webhook) and a card left
 * unpaid (POST /api/deposit/release) end it too (`releaseHold`); otherwise
 * it lapses after HOLD_MS. All holds
 * sit under one key, rewritten without the lapsed ones on each new hold.
 * ─────────────────────────────────────────────────────────────── */

export const HOLD_MS = 10 * 60e3;
/** `take` names one taking of the hold: a fresh one each time, carried on that payment's intent (`metadata.take`). */
export type Hold = { start: number; end: number; until: number; take?: string };
const HOLDS = "holds";
export type HoldResult = { ok: true; until: number; /** How long it holds. Unset from a lock Worker older than 2026-12-29. */ minutes?: number } | { ok: false; reason: "taken" | "held" | "unknown" };

/** Holds still running at `now`, by id. */
export async function liveHolds(store: Store, now = Date.now()): Promise<Record<string, Hold>> {
  const all = (await store.get<Record<string, Hold>>(HOLDS)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, h]) => h.until > now));
}
/** The busy spans of every live hold but `mine`. */
const heldOthers = async (store: Store, mine?: string): Promise<Busy[]> =>
  Object.entries(await liveHolds(store))
    .filter(([id]) => id !== mine)
    .map(([, h]) => ({ start: h.start, end: h.end }));

/** Holds `start` for hold `id` if no other hold and nothing on the calendars is in the way. Call it only through the lock. */
export async function holdOwn(
  store: Store,
  secret: string | undefined,
  { id, slug, start, take, extras }: { id: string; slug: string; start: string; take?: string; extras?: string },
  kv?: HoursKV,
): Promise<HoldResult> {
  const rule = ruleFor(slug, extras);
  const t = Date.parse(start);
  if (!rule || isNaN(t)) return { ok: false, reason: "unknown" };
  const holds = await liveHolds(store);
  const others = Object.entries(holds).filter(([k]) => k !== id);
  if (
    clashes(
      rule,
      others.map(([, h]) => h),
      t,
    )
  )
    return { ok: false, reason: "held" };
  if (!(await openNow(secret, slug, start, { kv, hours: await readHours(store), extras }))) return { ok: false, reason: "taken" };
  const until = Date.now() + HOLD_MS;
  await store.put(HOLDS, { ...holds, [id]: { start: t, end: t + rule.length * MINUTE_MS, until, take } });
  return { ok: true, until, minutes: rule.length };
}

/** Ends hold `id`: its booking is made, its payment failed, or its card was left. Call it only through the lock.
    With `take` (a failed payment's webhook), only that taking: the tab's retry may hold the same id again by then. */
export async function releaseHold(store: Store, id: string, take?: string): Promise<{ released: boolean }> {
  const holds = await liveHolds(store);
  if (!(id in holds) || (take !== undefined && holds[id].take !== take)) return { released: false };
  delete holds[id];
  await store.put(HOLDS, holds);
  return { released: true };
}

/** Books `b` if its time is still open. Call it only through the lock. Throws when Google fails. */
export async function bookOwn(store: Store, secret: string | undefined, b: BookInput, kv?: HoursKV): Promise<BookResult> {
  const rule = ruleFor(b.slug, b.extras);
  if (!rule) return { ok: false, reason: "unknown" };
  // A deposit books once, however often Stripe delivers it.
  if (b.intent) {
    const r = await bookingByIntent(store, b.intent);
    if (r) return { ok: true, record: r };
  }
  const now = Date.now();
  const at = typeof b.at === "number" && b.at < now ? Math.max(b.at, now - NOTICE_GRACE_MS) : now;
  const held = await heldOthers(store, b.hold);
  if (!(await openNow(secret, b.slug, b.start, { kv, hours: await readHours(store), now: at, held, extras: b.extras })))
    return { ok: false, reason: "taken" };

  const id = newId();
  const end = new Date(Date.parse(b.start) + rule.length * MINUTE_MS).toISOString();
  const price = b.intent ? priceOfEvent(b.slug) : null;
  const total = b.total ?? (price == null ? undefined : priceBehind(b.slug, b.deposit, price) + extrasTotal(b.slug, b.extras));
  const meet = rule.call && b.via !== "Phone";
  const ev = await googleApi<{ id: string; hangoutLink?: string }>(
    secret,
    `/calendars/primary/events?sendUpdates=none${meet ? "&conferenceDataVersion=1" : ""}`,
    {
      body: {
        summary: `${rule.title}: ${b.name}`,
        description: description(b, id, total),
        start: { dateTime: b.start, timeZone: TZ },
        end: { dateTime: end, timeZone: TZ },
        attendees: [{ email: b.email, displayName: b.name }],
        ...(b.where ? { location: b.where } : {}),
        extendedProperties: { private: { jgBooking: id } },
        ...(meet ? { conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
      },
    },
  );
  const record: BookingRecord = {
    id,
    eventId: ev.id,
    slug: b.slug,
    session: rule.title,
    ...(rule.call ? { call: true } : {}),
    start: new Date(b.start).toISOString(),
    end,
    firstStart: new Date(b.start).toISOString(),
    timeZone: b.timeZone,
    name: b.name,
    email: b.email,
    ...(b.phone ? { phone: b.phone } : {}),
    ...(meet && ev.hangoutLink ? { where: ev.hangoutLink } : b.where ? { where: b.where } : {}),
    ...(b.notes ? { notes: b.notes } : {}),
    ...(b.extras ? { extras: b.extras } : {}),
    ...(total != null ? { total } : {}),
    ...(b.via ? { via: b.via } : {}),
    ...(b.answers ? { answers: b.answers } : {}),
    ...(b.source ? { source: b.source } : {}),
    ...(b.cameFrom ? { cameFrom: b.cameFrom } : {}),
    ...(b.intent ? { intent: b.intent } : {}),
    ...(b.intent && b.deposit ? { deposit: b.deposit } : {}),
    ...(b.intent && b.paidInFull ? { paidInFull: b.paidInFull } : {}),
    ...(b.intent ? { fee: BOOKING_FEE } : {}),
    at: new Date().toISOString(),
  };
  try {
    // The intent first: a record without it would be booked again by the deposit's retry.
    if (b.intent) await store.put(intentKey(b.intent), id);
    await saveBooking(store, record);
  } catch (e) {
    // Unsaved, the event would hold the time against the retry and stay after the refund: take it off again.
    await googleApi(secret, `/calendars/primary/events/${encodeURIComponent(ev.id)}?sendUpdates=none`, { method: "DELETE" }).catch(
      (d: unknown) => console.error("booking event left after a failed save", ev.id, String(d)),
    );
    throw e;
  }
  // The event holds the time now. A hold left behind only lapses early, so a failed write is logged, never thrown.
  if (b.hold) await releaseHold(store, b.hold).catch((e: unknown) => console.error("booking hold left", String(e)));
  return { ok: true, record };
}

/**
 * The Inbox row and the lead for a booking the site made.
 * `deposit` is the Stripe link. Never
 * throws: the booking is made, a failed copy must not undo it.
 */
export async function recordBooking(env: BookingEnv, r: BookingRecord, deposit?: string) {
  const now = Date.now();
  const { added, due } = owedOn(r);
  const id = crypto.randomUUID();
  const stored = bookingEnquiry(
    {
      type: r.slug,
      eventTitle: r.session,
      uid: r.id,
      startTime: r.start,
      endTime: r.end,
      location: r.where,
      additionalNotes: [
        r.phone && `Phone: ${r.phone}`,
        r.via && `Call: ${r.via}`,
        r.answers && answersNote(r.answers, Date.parse(r.at)),
        added && `Extras: ${added.join(", ")}`,
        r.notes,
        `Booked on the site (${r.id}).`,
      ]
        .filter(Boolean)
        .join("\n"),
      attendees: [{ name: r.name, email: r.email }],
    },
    now,
    id,
  );
  if (deposit) Object.assign(stored, { deposit, depositUsd: depositPaid(r) });
  try {
    // Sealed (lib/leads/inbox-store.ts). Without LEADS_KEY no row is written, plain or otherwise; the lead below
    // refuses the same way, and the booking itself stands.
    const seal = await sealerFor(env);
    if (!seal) console.error("booking inbox", "LEADS_KEY unset or malformed, row not stored");
    else if (env.INBOX) await putEnquiry(env.INBOX, seal, enquiryKey(now, id.slice(0, 8)), stored);
  } catch (e) {
    console.error("booking inbox", String(e));
  }
  // The lead desk: the person's row moves to Call booked or Confirmed. The Stripe link goes on the lead too: its Deposit row,
  // balance and paid flag read `deposit` (the site engine's bookings had none until 2026-12-03, Yves Roland Kolé's showed "None").
  // A session with a fixed price brings its quote (studio digitals $300), kept only while the lead has none of his own.
  // A session a gift paid for whole has no balance to quote.
  // shortcut: the extras on a full gift are owed in the note only; the desk's gift jobs have no balance to hold them.
  const price = r.call || r.paidInFull ? null : (r.total ?? priceOfEvent(r.slug));
  const photos = r.call ? undefined : photoCount(promises(r.slug, r.extras));
  await recordLead(env, r.email, {
    event: {
      at: r.at,
      kind: r.call ? "call" : "booking",
      ref: r.id,
      ...(!r.call && r.total != null ? { total: r.total } : {}),
      ...(depositPaid(r) ? { deposit: depositPaid(r) } : {}),
      ...(photos ? { photos } : {}),
      note: r.answers
        ? `${r.session}${ANSWERS_SEP}${answersLine(r.answers, Date.parse(r.at))}`
        : [r.session, [...(added ?? []), ...(r.paidInFull && due ? [`$${due} due for the extras`] : [])].join(", ")]
            .filter(Boolean)
            .join(ANSWERS_SEP),
    },
    name: r.name,
    // The kind they picked is only a first word on it: one Julian or an earlier inquiry set stays.
    ...(r.answers ? { kindIfNone: r.answers.kind?.toLowerCase() ?? r.slug } : { kind: r.slug }),
    when: r.start,
    ...(deposit ? { deposit } : {}),
    ...(r.paidInFull ? { paidInFull: r.paidInFull } : {}),
    ...(price != null ? { quote: price } : {}),
    ...(bookingSource(r) ? { source: bookingSource(r) } : {}),
  });
}

export type ChangeResult =
  | { ok: true; record: BookingRecord; was: BookingRecord }
  | { ok: false; reason: "missing" | "past" | "cancelled" | "taken" | "moves" | "movedOnce" | "late" };

/** Cancels booking `id`: the event leaves hello@'s calendar, the record is marked. Call it only through the lock. */
export async function cancelOwn(store: Store, secret: string | undefined, id: string): Promise<ChangeResult> {
  const was = await findBooking(store, id);
  if (!was) return { ok: false, reason: "missing" };
  if (was.cancelled) return { ok: false, reason: "cancelled" };
  if (Date.parse(was.start) <= Date.now()) return { ok: false, reason: "past" };
  try {
    await googleApi(secret, `/calendars/primary/events/${encodeURIComponent(was.eventId)}?sendUpdates=none`, { method: "DELETE" });
  } catch (e) {
    // Deleted by hand on the calendar already: the cancel still stands.
    const s = statusOf(e);
    if (s !== 404 && s !== 410) throw e;
  }
  const record = { ...was, cancelled: new Date().toISOString() };
  await saveBooking(store, record);
  // A time is free again: whoever left an address for it is marked ready (`lib/booking/waitlist.ts`). Never undoes the cancel.
  await markWaiting(store, was.slug, was.start).catch((e: unknown) => console.error("waitlist mark", String(e)));
  return { ok: true, record, was };
}

/** Moves booking `id` to `start` if that time is open. Call it only through the lock. */
export async function rescheduleOwn(
  store: Store,
  secret: string | undefined,
  id: string,
  start: string,
  kv?: HoursKV,
): Promise<ChangeResult> {
  const was = await findBooking(store, id);
  if (!was) return { ok: false, reason: "missing" };
  if (was.cancelled) return { ok: false, reason: "cancelled" };
  if (Date.parse(was.start) <= Date.now()) return { ok: false, reason: "past" };
  if ((was.moves ?? 0) >= MAX_MOVES) return { ok: false, reason: "moves" };
  // A mini moves once.
  if (miniOf(was.slug) && (was.moves ?? 0) >= MINI_MOVES) return { ok: false, reason: "movedOnce" };
  // Inside the last day a slot cannot be sold again, so it no longer moves.
  if (Date.parse(was.start) - Date.now() < MOVE_HOURS * HOUR_MS) return { ok: false, reason: "late" };
  const rule = ruleFor(was.slug, was.extras);
  const t = Date.parse(start);
  const held = await heldOthers(store);
  if (
    !rule ||
    isNaN(t) ||
    !(await openNow(secret, was.slug, start, { mine: was, kv, hours: await readHours(store), held, extras: was.extras }))
  )
    return { ok: false, reason: "taken" };
  const end = new Date(t + rule.length * MINUTE_MS).toISOString();
  await googleApi(secret, `/calendars/primary/events/${encodeURIComponent(was.eventId)}?sendUpdates=none`, {
    method: "PATCH",
    body: { start: { dateTime: new Date(t).toISOString(), timeZone: TZ }, end: { dateTime: end, timeZone: TZ } },
  });
  // A moved booking is reminded again before its new time.
  const record: BookingRecord = { ...was, start: new Date(t).toISOString(), end, moves: (was.moves ?? 0) + 1 };
  delete record.reminded;
  delete record.headsUp;
  delete record.remindFailed;
  delete record.headsFailed;
  await saveBooking(store, record);
  return { ok: true, record, was };
}

/* Julian's plan (piece 5): a reminder 23 to 24 hours ahead, from an hourly
   cron. A booking made inside that last day already has its fresh "You're
   in." mail, so it gets none. */

/** Bookings whose reminder is due at `now`: live, not reminded, starting within 24 hours, booked before that last day. A late or skipped run still catches them. */
export const dueReminders = async (store: Store, now = Date.now()) =>
  (await allBookings(store)).filter((r) => {
    const t = Date.parse(r.start);
    const live = !r.cancelled && !r.reminded;
    const withinADay = t > now && t - now <= DAY_MS;
    const bookedBefore = Date.parse(r.at) <= t - DAY_MS;
    return live && withinADay && bookedBefore;
  });

/** Paid bookings whose heads-up is due at `now`: live, not sent, the early refund still open (over 48 hours
    before the time it is judged by), starting within 72 hours, booked before that. A run that comes late sends
    nothing rather than a claim that is no longer true. */
export const dueHeadsUp = async (store: Store, now = Date.now()) =>
  (await allBookings(store)).filter((r) => {
    const t = Date.parse(r.start);
    const judged = Math.min(t, Date.parse(r.firstStart ?? r.start));
    const ahead = HEADS_UP_HOURS * HOUR_MS;
    const live = !!r.intent && !r.cancelled && !r.headsUp;
    const withinAhead = t - now <= ahead;
    const refundOpen = judged - now > REFUND_HOURS * HOUR_MS;
    const bookedBefore = Date.parse(r.at) <= t - ahead;
    return live && withinAhead && refundOpen && bookedBefore;
  });

/** Marks booking `id` as sent its heads-up. */
export async function markHeadsUp(store: Store, id: string, now = Date.now()) {
  const r = await findBooking(store, id);
  if (r) await saveBooking(store, { ...r, headsUp: new Date(now).toISOString() });
}

/** Marks booking `id` reminded. */
export async function markReminded(store: Store, id: string, now = Date.now()) {
  const r = await findBooking(store, id);
  if (r) await saveBooking(store, { ...r, reminded: new Date(now).toISOString() });
}

/** Notes that booking `id`'s reminder (`kind` "reminded") or heads-up ("headed") failed to send, so it stays due for one more try. */
export async function markMissed(store: Store, id: string, kind: "reminded" | "headed", now = Date.now()) {
  const r = await findBooking(store, id);
  if (r) await saveBooking(store, { ...r, [kind === "reminded" ? "remindFailed" : "headsFailed"]: new Date(now).toISOString() });
}

/* ── reaching the lock from a route ───────────────────────────── */

/** What the booking flow reads off the Worker's env: the lock, the lead store, the mailers, Stripe and the link secret. */
export type BookingEnv = LeadStore &
  LockEnv & {
    INBOX?: CloudflareEnv["INBOX"];
    EMAIL?: CloudflareEnv["EMAIL"];
    CLIENT_EMAIL?: CloudflareEnv["CLIENT_EMAIL"];
    STRIPE_SECRET_KEY?: string;
    BOOKING_SECRET?: string;
  };

/** Julian's hours from the lock, or the defaults when it cannot answer (the lock rechecks every booking anyway). */
export const liveHours = (env: LockEnv) =>
  lockOp(env, "hours", null).then(
    (x) => x.hours,
    () => DEFAULT_HOURS,
  );
