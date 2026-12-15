import { EVENTS } from "@/lib/booking/rules";
import { takesDeposit } from "@/lib/leads/deposit-terms";
import { bookingToken } from "@/lib/booking/manage-link";
import { CLIENT_FROM, HELLO, clientReplyTo } from "@/lib/email/client-mail";
import { SIG_TEXT } from "@/lib/email/email-signature";
import { asRecord } from "@/lib/json";
import { lockOp, type LockEnv } from "@/lib/lock/client";
import type { Store } from "@/lib/lock/store";
import { canonicalEmail } from "@/lib/seal";
import { DAY_MS, TZ } from "@/lib/time-zone";
import { sha256Hex } from "@/lib/token";
import { isEmail } from "@/lib/utils";

/* ── "Tell me when a date opens" ──────────────────────────────────
 * A visitor who finds no time leaves an address for one session (and
 * a month, if they care about one). When a time frees up, they get one
 * email, and the entry goes. Nothing else is kept: the address, the
 * session, the month, when it was left and when it lapses.
 *
 * The list is one key in the booking lock's storage, next to the bookings
 * it watches: a cancel (`cancelOwn`) marks the waiting entries ready in the
 * same queued step, so a mark can never race a signup. The lock cannot mail
 * (no CLIENT_EMAIL there), so `sendWaitlist` claims the ready entries from
 * the site's cancel path and from the booking Worker's hourly run, and mails
 * them from book@ like the other client mail.
 *
 * Sending is ON (`WAITLIST_SEND`): Julian approved the email's text on
 * 2026-12-13 and said yes to turning it on on 2026-12-14. Off, a ready entry
 * is only logged once (slug and a hash prefix, no address) and stays waiting,
 * so nobody who signed up is dropped; on, every ready entry is mailed on the
 * next run.
 *
 * Marked today: a cancel. Not yet: a released hold (needs the hold to know
 * its session) and a month opening in Hours; both are follow-ups.
 * ─────────────────────────────────────────────────────────────── */

/** On since 2026-12-14 (Julian's yes); set false to hold mail without dropping anyone. */
export const WAITLIST_SEND = true;
export const WAIT_DAYS = 60;
/** One key holds the list, so it is capped well under a Durable Object value's 128 KiB. */
export const WAIT_MAX = 300;
/** A claimed entry is not handed out again for this long: the cancel path and the hourly run never mail one twice. */
const CLAIM_MS = 10 * 60e3;
const SITE = "https://juliangigola.com";

export type Wait = {
  email: string;
  slug: string;
  /** "2027-01", Julian's zone: only a time freed in that month counts. Unset: any time. */
  month?: string;
  at: number;
  until: number;
  /** A time freed up for it. */
  ready?: number;
  /** Send off: logged as would-be mail once. */
  noted?: number;
  claimed?: number;
};
export type WaitEntry = Wait & { key: string };

/* ── what a visitor sends ─────────────────────────────────────── */

const monthOf = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(ms).slice(0, 7);

/** The visitor's signup, checked, or the reason it is not one. */
export type ParsedWait = { ok: true; email: string; slug: string; month?: string } | { ok: false; reason: string };
export function parseWait(raw: unknown, now = Date.now()): ParsedWait {
  const b = asRecord(raw);
  const slug = typeof b.slug === "string" ? b.slug : "";
  const email = typeof b.email === "string" ? b.email.trim() : "";
  if (!takesDeposit(slug)) return { ok: false, reason: "Not a paid session." };
  if (!isEmail(email)) return { ok: false, reason: "That email does not look right." };
  if (b.month == null || b.month === "") return { ok: true, email, slug };
  const m = typeof b.month === "string" ? b.month : "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m) || m < monthOf(now)) return { ok: false, reason: "Pick a month that has not passed." };
  return { ok: true, email, slug, month: m };
}

/* ── in the lock: call these only through its queue ───────────── */

const WL = "wl";
/** A person is one hash, whatever dots or plus tags they type. */
export const personOf = async (email: string) => (await sha256Hex(canonicalEmail(email))).slice(0, 32);
const keyOf = async (slug: string, email: string) => `${slug}:${await personOf(email)}`;

async function live(store: Store, now: number) {
  const all = (await store.get<Record<string, Wait>>(WL)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, w]) => w.until > now));
}

/** Keeps the address for the session: one entry per address and session, so a repeat only moves its month and expiry. */
export async function addWait(store: Store, a: { email: string; slug: string; month?: string }, now = Date.now()) {
  const all = await live(store, now);
  const key = await keyOf(a.slug, a.email);
  if (!(key in all) && Object.keys(all).length >= WAIT_MAX) return { ok: false };
  all[key] = { email: a.email, slug: a.slug, ...(a.month ? { month: a.month } : {}), at: now, until: now + WAIT_DAYS * DAY_MS };
  await store.put(WL, all);
  return { ok: true };
}

/** A time of `slug` at `start` is free again: the entries waiting for it are ready. Returns how many. */
export async function markWaiting(store: Store, slug: string, start: string, now = Date.now()) {
  const all = await live(store, now);
  const m = monthOf(Date.parse(start));
  const hit = Object.values(all).filter((w) => w.slug === slug && (!w.month || w.month === m) && !w.ready);
  for (const w of hit) w.ready = now;
  if (hit.length) await store.put(WL, all);
  return hit.length;
}

/** The ready entries to act on now, each handed out once. Sending: those not claimed in the last CLAIM_MS, now claimed.
    Not sending: those not yet noted, now noted. */
export async function claimWaits(store: Store, send: boolean, now = Date.now()) {
  const all = await live(store, now);
  const out: WaitEntry[] = [];
  for (const [key, w] of Object.entries(all)) {
    if (!w.ready || (send ? w.claimed && now - w.claimed < CLAIM_MS : w.noted)) continue;
    if (send) w.claimed = now;
    else w.noted = now;
    out.push({ key, ...w });
  }
  if (out.length) await store.put(WL, all);
  return { entries: out };
}

/** Removes entries: mailed, or asked off. */
async function dropWhere(store: Store, drop: (key: string) => boolean) {
  const all = await live(store, Date.now());
  const gone = Object.keys(all).filter(drop);
  for (const k of gone) delete all[k];
  await store.put(WL, all);
  return gone.length;
}
export const dropWaits = (store: Store, keys: string[]) => dropWhere(store, (k) => keys.includes(k));
/** Every entry of one person (`personOf`), whatever the session. */
export const forgetWaits = (store: Store, person: string) => dropWhere(store, (k) => k.endsWith(`:${person}`));

/** What the list holds about one address, for a privacy request. */
export async function waitsFor(store: Store, email: string) {
  const person = await personOf(email);
  return Object.entries(await live(store, Date.now()))
    .filter(([k]) => k.endsWith(`:${person}`))
    .map(([, w]) => ({ slug: w.slug, month: w.month, askedAt: new Date(w.at).toISOString(), lapsesAt: new Date(w.until).toISOString() }));
}

/* ── the email ────────────────────────────────────────────────── */

const monthName = (m: string) =>
  new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(Date.parse(`${m}-15T12:00:00Z`));

/** The one email an entry gets. `off`: the link that takes the address off every list, when BOOKING_SECRET lets it be signed. */
export function waitMail(w: { slug: string; month?: string }, off?: string) {
  const title = EVENTS[w.slug]?.title ?? "a session";
  return {
    subject: `A time opened up: ${title}`,
    text: [
      "Hi,",
      "",
      `You asked me to tell you when a ${title.toLowerCase()} time opens${w.month ? ` in ${monthName(w.month)}` : ""}. One just did.`,
      "",
      `Pick it here: ${SITE}/book`,
      "",
      "Times go fast, so it may be taken by the time you look.",
      "",
      "This is the only email I'll send about it.",
      off && `If you didn't ask, ignore this, or use this link and I'll never write again: ${off}`,
      SIG_TEXT,
    ]
      .filter((l) => l !== undefined)
      .join("\n"),
  };
}

/**
 * The Leads desk's "Send test": the real email with sample values, to hello@ only, "TEST: " on the subject. The address is
 * fixed here; it reads and writes no waitlist entry. `now` picks the sample month (the next one, UTC).
 */
export async function sendWaitTest(mailer: CloudflareEnv["CLIENT_EMAIL"] | undefined, now = Date.now()) {
  if (!mailer) return false;
  const d = new Date(now);
  const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
  const m = waitMail({ slug: "portraits", month }, `${SITE}/api/waitlist?p=test&t=test`);
  await mailer.send({ to: HELLO, from: CLIENT_FROM, replyTo: clientReplyTo(), ...m, subject: `TEST: ${m.subject}` });
  return true;
}

/* ── sending ──────────────────────────────────────────────────── */

export type WaitEnv = LockEnv & { CLIENT_EMAIL?: CloudflareEnv["CLIENT_EMAIL"]; BOOKING_SECRET?: string };

/**
 * Mails the ready entries one email each and removes them; with `send` off, only logs them (once each). A failed send leaves
 * the entry, claimed for ten minutes, so the next run tries again. Never throws: it runs after a cancel that already stands.
 */
export async function sendWaitlist(env: WaitEnv, send = WAITLIST_SEND, now = Date.now()) {
  try {
    const { entries } = await lockOp(env, "waitClaim", { send });
    if (!send) {
      // The address is masked in logs anyway (`lib/scrub.ts`): the session and a hash prefix say which entry.
      for (const e of entries) console.log("waitlist would mail (send off)", e.slug, e.key.split(":")[1].slice(0, 8));
      return { sent: 0, would: entries.length };
    }
    const done: string[] = [];
    for (const e of entries) {
      const secret = env.BOOKING_SECRET;
      const person = e.key.split(":")[1];
      const off = secret
        ? `${SITE}/api/waitlist?p=${person}&t=${await bookingToken(secret, `wl:${person}`, now + WAIT_DAYS * DAY_MS)}`
        : undefined;
      try {
        await env.CLIENT_EMAIL?.send({ to: e.email, from: CLIENT_FROM, replyTo: clientReplyTo(), ...waitMail(e, off) });
        if (env.CLIENT_EMAIL) done.push(e.key);
      } catch (err) {
        console.error("waitlist mail", String(err));
      }
    }
    if (done.length) await lockOp(env, "waitDone", done);
    return { sent: done.length, would: 0 };
  } catch (e) {
    console.error("waitlist", String(e));
    return { sent: 0, would: 0 };
  }
}
