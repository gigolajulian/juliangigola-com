import { bookOwn, bookingByIntent, type BookInput, type BookResult, type BookingRecord } from "@/lib/booking/engine";
import type { HoursKV } from "@/lib/booking/slots";
import type { Store } from "@/lib/lock/store";

/* ── "Give a session": the gift code ─────────────────────────────────
 * A gift is bought through Stripe (`app/api/gift`), $250, and the paid
 * webhook mints one code for it (`mintGift`). The code is spent at the deposit
 * step (`giftBookOwn`): it covers a session's whole deposit, books through the
 * same engine as a card deposit, and is marked redeemed in the same queued step,
 * so a second try finds it used. A failed booking leaves the code unspent.
 *
 * This file is what the booking lock runs (`worker/booking-lock.ts`): store
 * and pure code only. The Worker's side (mail, hello@, the lead) is `gift-flow.ts`.
 * Test mode only until Julian says live: `giftsOn`.
 * ─────────────────────────────────────────────────────────────── */

/** What marks a gift's PaymentIntent in its metadata, as `deposit` marks a deposit's. */
export const GIFT_KIND = "gift";
/** The one size, in cents: it covers the deposit of any session on the site (the largest is $250). */
export const GIFT_CENTS = 25000;
const VALID_MS = 365 * 864e5;

/** Mail to the buyer or recipient is off until Julian reads the text and says so (PR body). The draft is still kept on the gift. */
export const GIFT_MAIL_ON = false;

/** Gifts run only when the Worker var GIFTS_ON is "1" and the Stripe key is a TEST key.
    A live key (`sk_live_`) is refused here on purpose: taking real money for gifts waits for Julian's word, and
    switching it on means changing this check in a reviewed PR, not only a var. */
export const giftsOn = (env: { GIFTS_ON?: string; STRIPE_SECRET_KEY?: string }) =>
  env.GIFTS_ON === "1" && /^sk_test_/.test(env.STRIPE_SECRET_KEY ?? "");

export const isGift = (pi: { metadata?: { [k: string]: string } }) => pi.metadata?.kind === GIFT_KIND;

/** The booking's `intent` for a gift-paid deposit: no card, so no `pi_`. Cancels skip Stripe for it. */
export const giftIntent = (code: string) => `gift:${code}`;
export const isGiftIntent = (intent: string | undefined) => !!intent?.startsWith("gift:");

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
export type Gift = {
  code: string;
  cents: number;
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
  redeemed?: { intent: string; booking: string; at: string };
};

const giftKey = (code: string) => `g:${code}`;
const byIntentKey = (intent: string) => `gi:${intent}`;

/** The email's text, as Julian. Plain, no exclamation marks. Goes to the recipient when there is one, else the buyer. */
export function giftMail(g: Pick<Gift, "code" | "cents" | "buyer" | "to" | "note" | "expires">): GiftMail {
  const toEmail = g.to?.email || g.buyer.email;
  const toName = (g.to?.email ? g.to.name : g.buyer.name) || "there";
  const usd = g.cents / 100;
  const until = new Date(g.expires).toLocaleDateString("en-US", {
    timeZone: "America/Los_Angeles",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const from = g.to?.email
    ? `${g.buyer.name} gave you a photo session with me.`
    : "Thank you for the gift. Here is the code to give or use.";
  return {
    to: toEmail,
    subject: g.to?.email ? `${g.buyer.name} gave you a photo session` : "Your gift code for a photo session",
    text: [
      `Hi ${toName},`,
      "",
      from,
      ...(g.note ? ["", `"${g.note}"`] : []),
      "",
      `Gift code: ${g.code}`,
      "",
      `It covers the $${usd} deposit on any session I take on the site. Pick a time at juliangigola.com/book and enter the code at the deposit step. No card is needed. It is good until ${until} and works once.`,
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
  buyer: { name: string; email: string };
  to?: { name?: string; email?: string };
  note?: string;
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
    intent: i.intent,
    buyer: i.buyer,
    ...(i.to?.email || i.to?.name ? { to: i.to } : {}),
    ...(i.note ? { note: i.note } : {}),
    at: new Date(now).toISOString(),
    expires: new Date(now + VALID_MS).toISOString(),
  };
  const gift: Gift = { ...base, mail: giftMail(base) };
  await store.put(giftKey(code), gift);
  return { gift, fresh: true };
}

export const readGift = (store: Store, code: string) => store.get<Gift>(giftKey(code)).then((g) => g ?? null);

/** Why a code cannot be spent now, or null if it can. */
export const spentWhy = (g: Gift | null, now = Date.now()) =>
  !g ? ("none" as const) : g.redeemed ? ("used" as const) : Date.parse(g.expires) <= now ? ("expired" as const) : null;

export type GiftBook = { code: string; booking: BookInput };
/** `repeat`: the booking this code already made, answered again; the caller does not redo the after-work. */
export type GiftBookResult =
  BookResult | { ok: true; record: BookingRecord; repeat: true } | { ok: false; reason: "none" | "used" | "expired" };

/**
 * Books `booking` (its `deposit` is the dollars the gift covers) and marks the code redeemed. Call it only through the lock,
 * where it runs one at a time: two tries on one code cannot both pass. The mark follows the booking, so a booking that
 * fails (time taken, Google down) leaves the code unspent. A booking this code already made is answered again to the same
 * person, never a cancelled one, never to anyone else: the repeat of a request whose answer was lost, or the retry of a
 * booking that lost its mark (marked now).
 */
export async function giftBookOwn(
  store: Store,
  secret: string | undefined,
  { code, booking }: GiftBook,
  kv?: HoursKV,
  now = Date.now(),
): Promise<GiftBookResult> {
  const g = await readGift(store, code);
  const intent = giftIntent(code);
  const mark = (booked: string) =>
    store.put(giftKey(code), { ...g, redeemed: { intent, booking: booked, at: new Date(now).toISOString() } });
  const had = g && (await bookingByIntent(store, intent));
  if (g && had) {
    if (!g.redeemed) await mark(had.id);
    return !had.cancelled && had.email === booking.email && had.slug === booking.slug
      ? g.redeemed
        ? { ok: true, record: had, repeat: true }
        : { ok: true, record: had }
      : { ok: false, reason: "used" };
  }
  const why = spentWhy(g, now);
  if (why || !g) return { ok: false, reason: why ?? "none" };
  const res = await bookOwn(store, secret, { ...booking, intent }, kv);
  if (res.ok) await mark(res.record.id);
  return res;
}
