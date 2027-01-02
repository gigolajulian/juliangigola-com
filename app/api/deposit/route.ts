import { getCloudflareContext } from "@opennextjs/cloudflare";
import { liveHours, parseBooking } from "@/lib/booking/engine";
import { lockOp } from "@/lib/lock/client";
import { asRecord } from "@/lib/json";
import { amountOf, intentForm } from "@/lib/booking/deposit";
import { CURRENCY, depositWas } from "@/lib/leads/deposit-terms";
import { giftDeposit, offersOf, pairOf, ruleFor, type ExtraKey } from "@/lib/booking/extras";
import { miniOf } from "@/lib/booking/minis";
import { openNow } from "@/lib/booking/slots";
import { PAYMENTS_DOWN, stripe } from "@/lib/stripe";
import { SMALL_BODY, bodyOf, json, limited, limitedFor, taken, upstreamError } from "@/lib/http";
import { sha256Hex } from "@/lib/token";
import { giftSplit, giftsOn, isLiveKey, normCode, spentWhy, type Gift } from "@/lib/booking/gift";
import { GIFT_SAYS, giftSessionSays, redeemGift } from "@/lib/booking/gift-flow";

/* ── a deposit starts ──────────────────────────────────────────────
 * The card posts the booking it wants; this holds the time in the lock
 * (`holdOwn`: still open in hello@'s calendar, no one else paying for it)
 * and creates the session's PaymentIntent for the Payment Element, the
 * hold's id on its metadata so the webhook's booking can use the time. The amount is set here from the session and its extras, never taken from the request.
 * The deposit is half of the two (`depositWith`), travel never in it. More time makes the hold longer.
 * Off (503) until STRIPE_SECRET_KEY is set. See `lib/booking/deposit.ts`.
 *
 * A `gift` code (`lib/booking/gift.ts`) pays the deposit with no card: the lock books the time and spends the code in
 * one step, and the answer is already "booked". A code that does not cover the whole deposit is refused for now
 * (a gift of the deposit always covers it); a part payment would need the webhook to spend the code.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const HOLD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HELD = "Someone is booking this time. Pick another.";

export async function POST(request: Request) {
  const { env, ctx } = await getCloudflareContext({ async: true });
  if (!env.STRIPE_SECRET_KEY) return json({ error: "Deposits are off." }, 503);

  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "deposit", request);
  if (slow) return slow;

  const raw = await bodyOf(request, SMALL_BODY);
  const parsed = parseBooking(raw);
  if (!parsed.ok) return json({ error: parsed.reason }, 400);
  const b = parsed.booking;
  // Per address typed in too: many networks starting deposits for one address meet the same five a minute.
  const busy = await limitedFor(env.PUBLIC_WRITE_LIMIT, "deposit", (await sha256Hex(b.email.trim().toLowerCase())).slice(0, 32));
  if (busy) return busy;

  // A page from before a price was taken off can still ask for the extra it priced: nothing is held or charged for it.
  if (b.extras?.split(",").some((k) => !offersOf(b.slug).includes(k as ExtraKey)))
    return json({ error: "That extra is not on sale right now. Reload the page and pick again." }, 409);

  const amount = amountOf(b.slug, b.extras);
  /** Portraits or a model test on digitals: a second session in the visit, sold only since pages check the answer's amount. */
  const pair = !!pairOf(b.slug, b.extras);

  // The deposit the page showed. One opened before a price changed is never charged the new figure. A page from before
  // 2026-12-30 says none: its figures were `depositWas`, and one with a pair checks the answer itself.
  const { shown, gift: paying } = asRecord(raw);
  const same = shown === undefined ? pair || !!miniOf(b.slug) || depositWas(b.slug) * 100 === amount : shown === amount / 100;
  if (!same && !paying) return json({ error: "The price changed since you opened this page. Reload it to see the new one.", code: "price" }, 409);

  // A gift code: read and checked before the time is held, spent only with the booking.
  const asking = asRecord(raw).gift;
  let gift: Gift | undefined;
  if (asking != null && asking !== "") {
    if (!giftsOn(env)) return json({ error: "Gift codes are off.", code: "gift" }, 503);
    const code = normCode(asking);
    const read = code ? await lockOp(env, "giftRead", code).catch(() => null) : { gift: null };
    if (!read) return json({ error: "Could not check the code. Try again." }, 502);
    const why = spentWhy(read.gift, Date.now(), isLiveKey(env.STRIPE_SECRET_KEY));
    // "used" goes on to the lock: the booking that spent the code, repeated after a lost answer, gets that booking back.
    if (!read.gift || why === "none" || why === "expired") return json({ error: GIFT_SAYS[why ?? "none"], code: "gift" }, 409);
    // A code books only the session it was bought for.
    if (read.gift.sessionType !== b.slug) return json({ error: giftSessionSays(read.gift), code: "gift_session" }, 409);
    // A deposit gift is for the session's own deposit, whatever it is now; a full one, or any against a pair's, must still reach it.
    if ((pair || read.gift.kind === "full") && giftSplit(giftDeposit(b.slug, b.extras) * 100, read.gift.cents).card > 0) return json({ error: GIFT_SAYS.short, code: "gift_short" }, 409);
    gift = read.gift;
  }

  // A gift books at once, so it takes no new hold: the lock rechecks the time, books and spends the code in one step.
  // The tab's own earlier hold (a card tried first) is passed so it does not block this booking, and is dropped with it.
  const asked = asRecord(raw).hold;
  if (gift) {
    try {
      const r = await redeemGift(
        env,
        env.STRIPE_SECRET_KEY,
        gift,
        b,
        typeof asked === "string" && HOLD_ID.test(asked) ? asked : undefined,
        ctx && ((p) => ctx.waitUntil(p)),
      );
      if (r.ok)
        return json({ gift: true, status: "booked", booking: { uid: r.record.id, start: r.record.start }, amount: 0, currency: CURRENCY });
      if (r.reason === "taken") return taken();
      if (r.reason === "session") return json({ error: giftSessionSays(gift), code: "gift_session" }, 409);
      return r.reason === "unknown" ? json({ error: "Not a paid session." }, 400) : json({ error: GIFT_SAYS[r.reason], code: "gift" }, 409);
    } catch (e) {
      return upstreamError("deposit gift", e, "Could not book that time. Try again.");
    }
  }

  // The card sends one hold id per tab (`holdId` in deposit-step.tsx), so its own hold never blocks its retry.
  const hold = typeof asked === "string" && HOLD_ID.test(asked) ? asked : crypto.randomUUID();
  // This taking of the hold only, so a late failure for an earlier intent never frees the retry's time.
  const take = crypto.randomUUID();
  try {
    const held = await lockOp(env, "hold", { id: hold, slug: b.slug, start: b.start, take, extras: b.extras }).catch((e: unknown) => {
      console.error("deposit hold", String(e));
      return null;
    });
    if (held && !held.ok) return held.reason === "held" ? json({ error: HELD, code: "held" }, 409) : taken();
    // A pair's deposit is charged only on a hold as long as the visit: a lock Worker older than the site knows no such extra,
    // and would book the short time at the short total.
    if (pair && held?.minutes !== ruleFor(b.slug, b.extras)?.length) {
      if (held) await lockOp(env, "release", { id: hold, take }).catch((e: unknown) => console.error("deposit release", String(e)));
      return json({ error: "Could not hold that time. Try again in a few minutes." }, 503);
    }
    // No answer from the lock: the check it makes, without the hold. The webhook's refund still backs a clash.
    if (!held && !(await openNow(env.GCAL_OAUTH, b.slug, b.start, { kv: env.INBOX, hours: await liveHours(env), extras: b.extras }))) return taken();
  } catch (e) {
    return upstreamError("deposit calendar", e, "Could not reach the calendar. Try again.");
  }

  try {
    const pi = await stripe(env.STRIPE_SECRET_KEY, "/payment_intents", intentForm(b, hold, take));
    return json({ clientSecret: pi.client_secret, intentId: pi.id, amount, currency: CURRENCY });
  } catch (e) {
    return upstreamError("deposit intent", e, PAYMENTS_DOWN);
  }
}
