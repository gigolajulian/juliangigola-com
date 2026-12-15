import { bookOwn, bookingByIntent, type BookInput, type BookResult, type BookingRecord } from "@/lib/booking/engine";
import type { HoursKV } from "@/lib/booking/slots";
import type { Store } from "@/lib/lock/store";

/* ── "Give a session": the gift code ─────────────────────────────────
 * A gift is bought through Stripe (`app/api/gift`) for one session type, its deposit or its full price (`giftCents`), and the paid
 * webhook mints one code for it (`mintGift`). The code is spent at the deposit
 * step (`giftBookOwn`): it covers the deposit (or the whole session), books through the
 * same engine as a card deposit, and is marked redeemed in the same queued step,
 * so a second try finds it used. A failed booking leaves the code unspent.
 *
 * This file is what the booking lock runs (`worker/booking-lock.ts`): store
 * and pure code only. The Worker's side (mail, hello@, the lead) is `gift-flow.ts`.
 * Test mode only until Julian says live: `giftsOn`.
 * ─────────────────────────────────────────────────────────────── */

/** What marks a gift's PaymentIntent in its metadata, as `deposit` marks a deposit's. */
export const GIFT_KIND = "gift";
const VALID_MS = 365 * 864e5;

/** Mail to the buyer or recipient is off until Julian reads the text and says so (PR body). The draft is still kept on the gift. */
export const GIFT_MAIL_ON = false;

/** Gifts run only when the Worker var GIFTS_ON is "1" and the Stripe key is a TEST key.
    A live key (`sk_live_`) is refused here on purpose: taking real money for gifts waits for Julian's word, and
    switching it on means changing this check in a reviewed PR, not only a var. */
export const giftsOn = (env: { GIFTS_ON?: string; STRIPE_SECRET_KEY?: string }) =>
  env.GIFTS_ON === "1" && /^sk_test_/.test(env.STRIPE_SECRET_KEY ?? "");

export const isGift = (pi: { metadata?: { [k: string]: string } }) => pi.metadata?.kind === GIFT_KIND;

/** The booking's `intent` for a gift-paid deposit: no card, so no `pi_`. Cancels skip Stripe for it.
    Each spend of a code has its own (`n`): a restored code books fresh, never onto its old cancelled booking. */
export const giftIntent = (code: string, n = 1) => `gift:${code}:${n}`;
export const isGiftIntent = (intent: string | undefined) => !!intent?.startsWith("gift:");
/** The code inside a gift intent (`gift:JG-XXXX-XXXX:n`, or the older `gift:JG-XXXX-XXXX`). */
export const giftCodeOf = (intent: string | undefined) => (isGiftIntent(intent) ? intent!.split(":")[1] : undefined);

/** True for a Stripe key that is not a test key: a gift minted under a test key is refused then. */
export const isLiveKey = (key: string | undefined) => !/^sk_test_/.test(key ?? "");
export const giftDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" });

// No 0 O 1 I L U: a code is read off an email and typed.
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const CODE = /^JG-[ABCDEFGHJKMNPQRSTVWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTVWXYZ2-9]{4}$/;

/** `JG-XXXX-XXXX`, 30^8 (about 39 bits). Unguessable at the rate limit (five tries a minute an address). */
export function newCode(): string {
  const out: string[] = [];
  while (out.length < 8) {
    // Bytes from 240 up are dropped so every letter is equally likely (240 = 8 * 30).
    for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 240 && out.length < 8) out.push(ALPHABET[b % 30]);
  }
  return `JG-${out.slice(0, 4).join("")}-${out.slice(4).join("")}`;
}

/** A typed code in its stored form (any case, stray spaces), or null if it is not shaped like one. */
export const normCode = (s: unknown) => {
  const c = typeof s === "string" ? s.trim().toUpperCase().replace(/\s+/g, "") : "";
  return CODE.test(c) ? c : null;
};

/** What a gift covers of a deposit, and what is left for a card. */
export const giftSplit = (depositCents: number, giftCents: number) => {
  const covered = Math.min(depositCents, giftCents);
  return { covered, card: depositCents - covered };
};

export type GiftMail = { to: string; subject: string; text: string };
/** What a gift pays: only the deposit (the balance is due on the day as ever), or the whole session. */
export type GiftKind = "deposit" | "full";
/** The session a gift is for, as the noun in its mails: the booking slugs of the five paid sessions. */
const WHAT: Record<string, string> = {
  portraits: "portrait session",
  headshots: "headshot session",
  graduation: "graduation session",
  digitals: "studio digitals session",
  "model-test": "model test session",
};
export const giftWhat = (sessionType: string | undefined) => `a ${WHAT[sessionType ?? ""] ?? "photo session"}`;
export type Gift = {
  code: string;
  /** Its value: the session's deposit, or its full price, in cents (`giftCents`), set when it was bought. */
  cents: number;
  /** The one session it books (a booking slug). Unset on a gift made before gifts were per session: refused at spend. */
  sessionType?: string;
  /** Unset: a deposit gift. */
  kind?: GiftKind;
  /** The purchase's PaymentIntent. */
  intent: string;
  buyer: { name: string; email: string };
  to?: { name?: string; email?: string };
  note?: string;
  /** ISO times. */
  at: string;
  expires: string;
  /** The email the code goes out in, kept whether or not it was sent (`GIFT_MAIL_ON`). */
  mail: GiftMail;
  /** The buyer's own copy, when the buyer named a recipient (else the one mail already goes to the buyer). */
  copy?: GiftMail;
  /** Minted while the Stripe key was a test key: refused whenever the key is live (`spentWhy`). */
  test?: true;
  /** How many times the code has been spent (restored ones too): the next spend's intent number is one more. */
  uses?: number;
  /** When the purchase was refunded or disputed: the code is void (`voidGift`) and reads as used. */
  void?: string;
  redeemed?: { intent: string; booking: string; at: string };
};

const giftKey = (code: string) => `g:${code}`;
const byIntentKey = (intent: string) => `gi:${intent}`;

const termsOf = (g: Pick<Gift, "cents" | "expires" | "sessionType" | "kind">) =>
  `${
    g.kind === "full"
      ? `It pays for ${giftWhat(g.sessionType)} in full, $${g.cents / 100}. Nothing is due on the day.`
      : `It covers the $${g.cents / 100} deposit on ${giftWhat(g.sessionType)}. The balance is due after the shoot.`
  } Pick a time at juliangigola.com/book and enter the code at the deposit step. No card is needed. It is good until ${giftDate(g.expires)} and works for one booking. If that booking is canceled 24 hours or more before the session, the code comes back.`;

type MailGift = Pick<Gift, "code" | "cents" | "buyer" | "to" | "note" | "expires" | "sessionType" | "kind">;

/** The email's text, as Julian. Plain, no exclamation marks. Goes to the recipient when there is one, else the buyer. */
export function giftMail(g: MailGift): GiftMail {
  const toEmail = g.to?.email || g.buyer.email;
  const toName = (g.to?.email ? g.to.name : g.buyer.name) || "there";
  const from = g.to?.email
    ? `${g.buyer.name} gave you ${giftWhat(g.sessionType)} with me.`
    : "Thank you for the gift. Here is the code to give or use.";
  return {
    to: toEmail,
    subject: g.to?.email ? `${g.buyer.name} gave you ${giftWhat(g.sessionType)}` : `Your gift code for ${giftWhat(g.sessionType)}`,
    text: [
      `Hi ${toName},`,
      "",
      from,
      ...(g.note ? ["", `"${g.note}"`] : []),
      "",
      `Gift code: ${g.code}`,
      "",
      termsOf(g),
      "",
      "If anything looks off, reply to this email.",
      "",
      "Julian",
    ].join("\n"),
  };
}

/** The buyer's copy when the code went to someone else: where it went, and the same code and terms. None with no recipient. */
export function giftCopy(g: MailGift): GiftMail | undefined {
  const to = g.to?.email;
  if (!to || to.toLowerCase() === g.buyer.email.toLowerCase()) return undefined;
  const who = g.to?.name || to;
  return {
    to: g.buyer.email,
    subject: `Copy: your gift to ${who}`,
    text: [
      `Hi ${g.buyer.name},`,
      "",
      `Thank you for the gift. I sent the code to ${to}. Here is a copy, in case you want to hand it over yourself.`,
      ...(g.note ? ["", `"${g.note}"`] : []),
      "",
      `Gift code: ${g.code}`,
      "",
      termsOf(g),
      "",
      "If anything looks off, reply to this email.",
      "",
      "Julian",
    ].join("\n"),
  };
}

export type MintInput = {
  intent: string;
  cents: number;
  sessionType: string;
  kind: GiftKind;
  buyer: { name: string; email: string };
  to?: { name?: string; email?: string };
  note?: string;
  /** The Stripe key was a test key when this was bought (the lock has no key to look at). */
  test?: boolean;
  /** Test clock. */
  now?: number;
};

/** The one code for a purchase, once however often Stripe delivers it. `fresh`: made by this call. Call it only through the lock. */
export async function mintGift(store: Store, i: MintInput): Promise<{ gift: Gift; fresh: boolean }> {
  let code = await store.get<string>(byIntentKey(i.intent));
  if (code) {
    const had = await store.get<Gift>(giftKey(code));
    if (had) return { gift: had, fresh: false };
  } else {
    do code = newCode();
    while (await store.get(giftKey(code)));
    // The index first: a crash before the gift is saved retries with the same code.
    await store.put(byIntentKey(i.intent), code);
  }
  const now = i.now ?? Date.now();
  const base = {
    code,
    cents: i.cents,
    sessionType: i.sessionType,
    kind: i.kind,
    intent: i.intent,
    buyer: i.buyer,
    ...(i.to?.email || i.to?.name ? { to: i.to } : {}),
    ...(i.note ? { note: i.note } : {}),
    at: new Date(now).toISOString(),
    expires: new Date(now + VALID_MS).toISOString(),
  };
  const copy = giftCopy(base);
  const gift: Gift = { ...base, mail: giftMail(base), ...(copy ? { copy } : {}), ...(i.test ? { test: true as const } : {}) };
  await store.put(giftKey(code), gift);
  return { gift, fresh: true };
}

export const readGift = (store: Store, code: string) => store.get<Gift>(giftKey(code)).then((g) => g ?? null);

/** Why a code cannot be spent now, or null if it can. `live`: the Stripe key is a live one, which refuses a test gift. */
export const spentWhy = (g: Gift | null, now = Date.now(), live = false) =>
  !g || (g.test && live)
    ? ("none" as const)
    : g.redeemed || g.void
      ? ("used" as const)
      : Date.parse(g.expires) <= now
        ? ("expired" as const)
        : null;

export type GiftBook = { code: string; booking: BookInput; /** The Stripe key is live (`isLiveKey`). */ live?: boolean };
/** `repeat`: the booking this code already made, answered again; the caller does not redo the after-work. */
export type GiftBookResult =
  BookResult | { ok: true; record: BookingRecord; repeat: true } | { ok: false; reason: "none" | "used" | "expired" | "session" };

/**
 * Books `booking` (its `deposit` is the dollars the gift covers) and marks the code redeemed. Call it only through the lock,
 * where it runs one at a time: two tries on one code cannot both pass. The mark follows the booking, so a booking that
 * fails (time taken, Google down) leaves the code unspent. A booking this code already made is answered again to the same
 * person, never a cancelled one, never to anyone else: the repeat of a request whose answer was lost, or the retry of a
 * booking that lost its mark (marked now). Each spend has its own intent (`giftIntent`), so a code restored by a cancel
 * (`restoreGift`) books fresh and never finds its old cancelled booking.
 */
export async function giftBookOwn(
  store: Store,
  secret: string | undefined,
  { code, booking, live }: GiftBook,
  kv?: HoursKV,
  now = Date.now(),
): Promise<GiftBookResult> {
  const g = await readGift(store, code);
  if (!g || (g.test && live)) return { ok: false, reason: "none" };
  const n = (g.uses ?? 0) + 1;
  const intent = g.redeemed?.intent ?? giftIntent(code, n);
  const mark = (booked: string) =>
    store.put(giftKey(code), { ...g, uses: n, redeemed: { intent, booking: booked, at: new Date(now).toISOString() } });
  const had = await bookingByIntent(store, intent);
  if (had) {
    if (!g.redeemed) await mark(had.id);
    return !had.cancelled && had.email === booking.email && had.slug === booking.slug
      ? g.redeemed
        ? { ok: true, record: had, repeat: true }
        : { ok: true, record: had }
      : { ok: false, reason: "used" };
  }
  // A code books only the session it was bought for.
  if (g.sessionType !== booking.slug) return { ok: false, reason: "session" };
  const why = spentWhy(g, now, live);
  if (why) return { ok: false, reason: why };
  // A full gift paid the whole session: the record says so (set here from the gift, never from the request).
  const res = await bookOwn(store, secret, { ...booking, intent, ...(g.kind === "full" ? { paidInFull: "gift" as const } : {}) }, kv);
  if (res.ok) await mark(res.record.id);
  return res;
}

/** What a cancel puts back on a code worth `giftCents`, given the cancel's `share` (`refundShare`, 1 from the desk).
    Option B (Julian, 2026-12-15): the whole code for any share above 0, nothing under 24 hours.
    Option A is one line: `Math.round(giftCents * share)` (a 70% cancel restores 70% of the value). */
export const restoredCents = (giftCents: number, share: number) => (share > 0 ? giftCents : 0);

export type GiftRestore = { code: string; booking: string; share: number };
export type GiftRestored = {
  /** The gift's purchase was refunded: it is not restored. */
  voided?: true;
  restored: { cents: number; expires: string; expired: boolean; sessionType?: string; kind?: GiftKind } | null;
};

/** Clears the code's used mark when the booking that spent it (`booking`) is cancelled, at the value `restoredCents` gives.
    Only acts for that booking, so a second call finds no mark and does nothing. Keeps the code's own expiry: a code past it
    is restored all the same, and `expired` tells the mail to say so. Call it only through the lock. */
export async function restoreGift(store: Store, { code, booking, share }: GiftRestore, now = Date.now()): Promise<GiftRestored> {
  const g = await readGift(store, code);
  if (!g?.redeemed || g.redeemed.booking !== booking) return { restored: null };
  if (g.void) return { restored: null, voided: true };
  const cents = restoredCents(g.cents, share);
  if (cents <= 0) return { restored: null };
  const next: Gift = { ...g, cents };
  delete next.redeemed;
  await store.put(giftKey(code), next);
  return { restored: { cents, expires: g.expires, expired: Date.parse(g.expires) <= now, sessionType: g.sessionType, kind: g.kind } };
}

/** Voids the gift bought with `intent` (its purchase was refunded or disputed): once, however often Stripe says so. `fresh`:
    voided by this call. A code already spent keeps its booking; only a restore is refused after this. None for an intent that
    is no gift. Call it only through the lock. */
export async function voidGift(store: Store, intent: string, now = Date.now()): Promise<{ gift: Gift | null; fresh: boolean }> {
  const code = await store.get<string>(byIntentKey(intent));
  const g = code ? await readGift(store, code) : null;
  if (!g) return { gift: null, fresh: false };
  if (g.void) return { gift: g, fresh: false };
  const next: Gift = { ...g, void: new Date(now).toISOString() };
  await store.put(giftKey(g.code), next);
  return { gift: next, fresh: true };
}
