import { afterBooked } from "@/lib/booking/confirm";
import { dashboardLink, SESSION } from "@/lib/booking/deposit";
import { lockOp } from "@/lib/lock/client";
import { manageLinks } from "@/lib/booking/manage-link";
import { GIFT_KIND, GIFT_MAIL_ON, giftWhat, isLiveKey, type Gift, type GiftKind, type GiftMail } from "@/lib/booking/gift";
import { priceOfEvent } from "@/lib/booking/catalog";
import { CURRENCY, DEPOSIT_SESSIONS, depositFor } from "@/lib/leads/deposit-terms";
import { alertAndLog } from "@/lib/leads/hello-log";
import { recordLead } from "@/lib/leads/lead-store";
import type { PaymentIntent } from "@/lib/leads/sync/stripe-payment";
import { CLIENT_FROM, clientReplyTo } from "@/lib/email/client-mail";
import { depositPaid, type BookingRecord } from "@/lib/booking/engine";
import { giftDeposit, keptExtras, lostExtras, owedOn } from "@/lib/booking/extras";
import { whenPT } from "@/lib/time-zone";
import type { Booking } from "@/lib/booking/rules";
import { logged } from "@/lib/utils";

/* ── the Worker's side of a gift ─────────────────────────────────────
 * Buying: `giftForm` is the PaymentIntent (`app/api/gift`); the paid webhook calls `giftPaid`, which mints the code
 * in the lock, logs the payment on the buyer's lead, tells hello@ and keeps the email (sent only if `GIFT_MAIL_ON`).
 * Spending: `redeemGift` books a deposit paid by a code, with no card (`app/api/deposit`).
 * The code itself, its storage and its one-time spend are `lib/booking/gift.ts`.
 * ─────────────────────────────────────────────────────────────── */

type Env = CloudflareEnv;

/** What a visitor reads when a code cannot be spent. */
export const GIFT_SAYS = {
  none: "That code is not right. Check it and try again.",
  used: "That gift has already been used.",
  expired: "That gift has expired.",
  short: "That gift does not cover this session's deposit.",
} as const;
/** What a visitor reads when a code is for another session. */
export const giftSessionSays = (g: Pick<Gift, "sessionType">) => `That gift is for ${giftWhat(g.sessionType)}. Pick that session to use it.`;

/** The sessions a gift can be for: the five paid ones. Weddings and the calls are quoted by hand. */
export const isGiftSession = (s: unknown): s is (typeof DEPOSIT_SESSIONS)[number] =>
  typeof s === "string" && (DEPOSIT_SESSIONS as readonly string[]).includes(s);
export const isGiftKind = (k: unknown): k is GiftKind => k === "deposit" || k === "full";

/** A gift's value in cents, from the catalog and never from a request: the session's deposit (`DEPOSIT`) or its full price
    (`priceOfEvent`, the price set in /admin). Null for a full gift of a session with no price (the model test). */
export function giftCents(sessionType: (typeof DEPOSIT_SESSIONS)[number], kind: GiftKind): number | null {
  if (kind === "deposit") return depositFor(sessionType) * 100;
  const full = priceOfEvent(sessionType);
  return full ? full * 100 : null;
}

export type GiftAsk = {
  sessionType: (typeof DEPOSIT_SESSIONS)[number];
  kind: GiftKind;
  /** From `giftCents`. */
  cents: number;
  buyerName: string;
  buyerEmail: string;
  toName?: string;
  toEmail?: string;
  note?: string;
};

/** The gift's PaymentIntent: the amount from the catalog, set here and never from the request. */
export function giftForm(a: GiftAsk): { [k: string]: string } {
  const form: { [k: string]: string } = {
    amount: String(a.cents),
    currency: CURRENCY,
    "payment_method_types[]": "card",
    receipt_email: a.buyerEmail,
    description: `Gift session from ${a.buyerName}: ${giftWhat(a.sessionType)}, ${a.kind === "full" ? "paid in full" : "deposit"}`,
    "metadata[kind]": GIFT_KIND,
    "metadata[sessionType]": a.sessionType,
    "metadata[giftKind]": a.kind,
    "metadata[buyerName]": a.buyerName,
    "metadata[buyerEmail]": a.buyerEmail,
  };
  if (a.toName) form["metadata[toName]"] = a.toName;
  if (a.toEmail) form["metadata[toEmail]"] = a.toEmail;
  if (a.note) form["metadata[note]"] = a.note;
  return form;
}

/** One kept email out through `CLIENT_EMAIL`, only when `GIFT_MAIL_ON`. Whether it went. A failed send is logged, never a failed webhook. */
async function mailOne(env: Env, m: GiftMail | undefined) {
  if (!GIFT_MAIL_ON || !env.CLIENT_EMAIL || !m?.to) return false;
  try {
    await env.CLIENT_EMAIL.send({ to: m.to, from: CLIENT_FROM, replyTo: clientReplyTo(), subject: m.subject, text: m.text });
    return true;
  } catch (e) {
    console.error("gift mail", String(e));
    return false;
  }
}

/** The code's email, and the buyer's copy when there is one. Whether the code's own went. */
const mailGift = async (env: Env, g: Gift) => {
  const sent = await mailOne(env, g.mail);
  await mailOne(env, g.copy);
  return sent;
};

/**
 * A paid gift intent: its code, once. Stripe may deliver twice; the lock answers the same code and only the first
 * delivery tells hello@ or mails. False when it should be tried again (the lock or the lead write failed).
 */
export async function giftPaid(env: Env, key: string, pi: PaymentIntent): Promise<boolean> {
  const m = pi.metadata ?? {};
  const buyer = { name: m.buyerName || "Someone", email: m.buyerEmail || pi.receipt_email || "" };
  const minted = await lockOp(env, "giftMint", {
    intent: pi.id,
    cents: pi.amount_received ?? pi.amount ?? 0,
    // `metadata.kind` already says "gift", so the gift's own kind is `giftKind`. Bad or missing: the code mints but books nothing (below).
    sessionType: isGiftSession(m.sessionType) ? m.sessionType : "",
    kind: isGiftKind(m.giftKind) ? m.giftKind : "deposit",
    buyer,
    ...(m.toEmail || m.toName ? { to: { name: m.toName, email: m.toEmail } } : {}),
    ...(m.note ? { note: m.note } : {}),
    // The lock has no key: it is told whether this purchase was made under a test one.
    ...(isLiveKey(env.STRIPE_SECRET_KEY) ? {} : { test: true }),
  }).catch((e: unknown) => {
    console.error("gift mint", String(e));
    return null;
  });
  if (!minted) return false;
  const g = minted.gift;
  // The note first: if the lead write below fails and Stripe retries, the code has already reached hello@.
  if (minted.fresh) {
    const sent = await mailGift(env, g);
    await alertAndLog(
      env,
      `Gift bought: $${g.cents / 100} from ${g.buyer.name}`,
      [
        `${g.buyer.name} <${g.buyer.email}>`,
        g.to?.email ? `For ${g.to.name ?? "them"} <${g.to.email}>` : "For themselves, or to hand on.",
        `${giftWhat(g.sessionType)}, ${g.kind === "full" ? "paid in full" : "the deposit"}.`,
        `Code: ${g.code}, good until ${g.expires.slice(0, 10)}.`,
        ...(g.sessionType ? [] : ["No session on this payment, so the code cannot be spent. Fix it by hand or refund it in Stripe."]),
        sent
          ? `Emailed to ${g.mail.to}${g.copy ? `, and a copy to ${g.copy.to}` : ""}.`
          : `Not emailed (gift mail is off). Send it by hand to ${g.mail.to}${g.copy ? `, and a copy to the buyer at ${g.copy.to}` : ""}.`,
        `Stripe: ${dashboardLink(pi.id, key)}`,
      ],
      { who: g.buyer.email ? g.buyer : undefined, log: { kind: "gift-bought", booking: pi.id } },
    ).catch(logged("gift alert", pi.id));
  }
  if (!buyer.email) return true;
  // A plain payment line on the buyer's lead, never `settles`: a $250 gift must not close a $250 invoice. The ref keeps a retry to one line.
  const r = await recordLead(env, buyer.email, {
    event: { at: new Date().toISOString(), kind: "payment", ref: pi.id, note: "Gift session", amount: g.cents / 100 },
    name: buyer.name,
  });
  return r.status !== "failed";
}

export type Redeemed =
  { ok: true; record: BookingRecord; repeat?: true } | { ok: false; reason: "none" | "used" | "expired" | "session" | "taken" | "unknown" };

/**
 * Books `b` paid by gift `g` (read already, checked by the route), with no card. The lock books and marks the code spent
 * in one step. After the booking: hello@'s note, the lead and the client's confirmation, handed to `wait` when the route can.
 */
export async function redeemGift(
  env: Env,
  key: string,
  g: Gift,
  b: Booking,
  hold: string | undefined,
  wait?: (p: Promise<unknown>) => void,
): Promise<Redeemed> {
  // A full gift pays the whole session, so its record carries the gift's value; a deposit gift, the session's own deposit as it is now: extras stay on the balance.
  const usd = g.kind === "full" ? g.cents / 100 : giftDeposit(b.slug, b.extras);
  const r = await lockOp(env, "giftBook", { code: g.code, live: isLiveKey(key), booking: { ...b, deposit: usd, ...(hold ? { hold } : {}) } });
  if (!r.ok) return r;
  // The same request again: its booking was made, mailed and filed the first time.
  if ("repeat" in r) return r;
  const record = r.record;
  const { added, due } = owedOn(record);
  const after = (async () => {
    await alertAndLog(
      env,
      `Booked with a gift: ${[SESSION[b.slug] ?? b.slug, whenPT(record.start), b.name].join(", ")}`,
      [
        `${b.name} <${b.email}>`,
        `Paid with gift code ${g.code} ($${usd} of the $${g.cents / 100}). No card was charged.`,
        ...(added ? [`Extras: ${added.join(", ")}`] : []),
        ...lostExtras(b.slug, b.extras, keptExtras(record)),
        g.kind === "full" && !due
          ? "Paid in full by gift: nothing is due on the day."
          : `${g.kind === "full" ? "The gift paid the session. The extras are" : "The balance is"} due after the shoot${due ? `: $${due}` : ""}.`,
        "Booked.",
      ],
      { who: b, log: { kind: "gift-booked", booking: record.id } },
    );
    await afterBooked(
      env,
      record,
      async () => ({
        ...b,
        ...owedOn(record),
        session: SESSION[b.slug] ?? b.slug,
        start: record.start,
        end: record.end,
        uid: record.id,
        deposit: {
          ref: "Gift code",
          gift: g.code,
          at: new Date().toISOString(),
          amount: depositPaid(record),
          fee: record.fee,
          ...(record.paidInFull ? { paidInFull: true as const } : {}),
        },
        manage: await manageLinks(env.BOOKING_SECRET, record),
      }),
      // The lead's deposit link is the gift's own purchase in Stripe.
      { deposit: dashboardLink(g.intent, key), email: b.email },
    );
  })().catch(logged("gift after", record.id));
  if (wait) wait(after);
  else await after;
  return r;
}
