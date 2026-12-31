import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isIntentId, bookDeposit, verifyStripe } from "@/lib/booking/deposit";
import { isDeposit } from "@/lib/leads/deposit-terms";
import { isGift } from "@/lib/booking/gift";
import { giftPaid } from "@/lib/booking/gift-flow";
import { recordLead } from "@/lib/leads/lead-store";
import { logPayment } from "@/lib/leads/sync/stripe-payment";
import { askPaid, onAskLead } from "@/lib/leads/sync/ask-paid";
import { sealerFor } from "@/lib/seal";
import { NO_STORE } from "@/lib/http";
import { lockOp } from "@/lib/lock/client";
import { alertAndLog } from "@/lib/leads/hello-log";
import { logged } from "@/lib/utils";

/* ── Stripe's webhook ──────────────────────────────────────────────
 * The source of truth for a deposit: the card saying it paid proves
 * nothing, Stripe's signed `payment_intent.succeeded` does. On it the
 * time is booked through the lock, or the deposit refunded (`bookDeposit`). Only
 * the site's own intents (`isDeposit`); anything else is left alone.
 *
 * Signed with STRIPE_WEBHOOK_SECRET; anything else is refused. Refuses
 * everything while either secret is unset.
 *
 * A deposit that is declined (`payment_intent.payment_failed`) or cancelled
 * gives its time back at once (`releaseHold`), instead of holding it for
 * HOLD_MS. A retry on the card makes a new hold. A 500 makes Stripe retry,
 * and a retry of a settled intent does nothing.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const text = (body: string, status: number) => new Response(body, { status, headers: NO_STORE });

export async function POST(request: Request) {
  const { env, ctx } = await getCloudflareContext({ async: true });
  if (!env.STRIPE_WEBHOOK_SECRET || !env.STRIPE_SECRET_KEY || !env.INBOX) return text("Not set up.", 503);

  const body = await request.text();
  if (!(await verifyStripe(body, request.headers.get("stripe-signature") ?? "", env.STRIPE_WEBHOOK_SECRET)))
    return text("Bad signature.", 401);

  let event: {
    type?: string;
    data?: {
      object?: {
        id?: string;
        amount?: number;
        amount_received?: number;
        /** When the intent was made, in seconds. */
        created?: number;
        currency?: string;
        receipt_email?: string | null;
        latest_charge?: string | null;
        description?: string | null;
        metadata?: { [k: string]: string };
      };
      /** What changed: on charge.refunded, the refunded total before this refund. */
      previous_attributes?: { amount_refunded?: number };
    };
  };
  try {
    event = JSON.parse(body);
  } catch {
    return text("Not JSON.", 400);
  }
  if (event.type === "charge.refunded") return refunded(env, event.data?.object as Charge | undefined, event.data?.previous_attributes);
  if (event.type === "payment_intent.payment_failed" || event.type === "payment_intent.canceled") {
    const pi = event.data?.object;
    const hold = pi?.metadata?.hold;
    const take = pi?.metadata?.take;
    // Only the site's own deposits hold a time, and only this intent's taking of it: a retry from the same tab
    // may hold the same id again before this lands. No lock: the hold lapses on its own, so nothing to retry.
    if (hold && take && pi && isDeposit(pi))
      await lockOp(env, "release", { id: hold, take }).catch((e: unknown) => console.error("stripe hold release", String(e)));
    return text("ok", 200);
  }
  if (event.type !== "payment_intent.succeeded") return text("ok", 200);

  const pi = event.data?.object;
  if (!pi?.id || !isIntentId(pi.id)) return text("No intent.", 400);
  // A gift's code is minted whether or not gifts are on now: a paid gift must never be lost.
  if (isGift(pi)) return (await giftPaid(env, env.STRIPE_SECRET_KEY, { ...pi, id: pi.id })) ? text("ok", 200) : text("Not minted.", 500);
  // A deposit he asked for by link: by its lead and ask, not the payer's address.
  if (pi.metadata?.ask && pi.metadata.lead) return (await askPaid(env, { ...pi, id: pi.id })) ? text("ok", 200) : text("Not logged.", 500);
  if (!isDeposit(pi)) {
    // Not on the lead yet: a 500 makes Stripe deliver it again.
    return (await logPayment(env, env.STRIPE_SECRET_KEY, { ...pi, id: pi.id })) ? text("ok", 200) : text("Not logged.", 500);
  }
  // The whole env: a hand-picked copy once dropped LEADS_KEY, so no deposit reached the lead's log.
  const status = await bookDeposit(
    { ...env, INBOX: env.INBOX, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY },
    pi.id,
    pi.metadata,
    pi.amount_received ?? pi.amount,
    typeof pi.created === "number" ? pi.created * 1000 : undefined,
    // The mails follow the answer: a slow send must not keep Stripe waiting until it drops the call.
    ctx && ((p) => ctx.waitUntil(p)),
  );
  // Still booking from an earlier delivery: Stripe retries until it ends or hello@ is warned.
  if (status === "booking") return text("Still booking.", 503);
  return text("ok", 200);
}

type Charge = {
  id?: string;
  payment_intent?: string | null;
  amount?: number;
  amount_refunded?: number;
  receipt_email?: string | null;
  billing_details?: { email?: string | null };
  metadata?: { [k: string]: string };
};

/** A refund, from the site or by hand in the dashboard, on the client's activity log. A full refund shares the
 * site's own ref (`refund-<intent>`), so a cancel's refund is never logged twice; a partial one is keyed by the running total.
 * The amount is this refund alone: the new refunded total less the one before it (`previous_attributes`), so a second
 * refund on one charge is never logged at the running total (audit 8853ae1, should-fix 7). */
async function refunded(env: CloudflareEnv, c: Charge | undefined, prev?: { amount_refunded?: number }) {
  // A gift whose whole purchase went back (a refund here or by hand in the dashboard) no longer has a working code.
  // Any refund voids it, a part one too (Julian, 2026-12-15). Disputes are not handled by this route, so a chargeback
  // arrives as the refund Stripe sends when it is lost, if at all.
  if (c?.payment_intent && c.amount_refunded && env.BOOKING_LOCK) {
    const v = await lockOp(env, "giftVoid", { intent: c.payment_intent }).catch((e: unknown) => {
      console.error("gift void", String(e));
      return null;
    });
    // A 500 makes Stripe deliver the refund again.
    if (!v) return text("Not voided.", 500);
    if (v.gift && v.fresh)
      await alertAndLog(
        env,
        `Gift refunded: ${v.gift.code}`,
        [
          `${v.gift.buyer.name} <${v.gift.buyer.email}>`,
          `The gift purchase (${c.payment_intent}) was ${c.amount_refunded >= (c.amount ?? Infinity) ? "refunded" : `partly refunded ($${c.amount_refunded / 100})`}, so code ${v.gift.code} is void.`,
          v.gift.redeemed
            ? `It was already spent on booking ${v.gift.redeemed.booking}. That booking stands: cancel it by hand if it should not.`
            : "It had not been spent.",
        ],
        { who: v.gift.buyer.email ? v.gift.buyer : undefined, log: { kind: "gift-refunded", booking: c.payment_intent } },
      ).catch(logged("gift refunded alert", c.payment_intent));
  }
  const email = c?.receipt_email || c?.billing_details?.email;
  if (!c?.payment_intent || !c.amount_refunded) return text("ok", 200);
  const full = c.amount_refunded >= (c.amount ?? Infinity);
  const change = {
    event: {
      at: new Date().toISOString(),
      kind: "refund" as const,
      ref: full ? `refund-${c.payment_intent}` : `refund-${c.payment_intent}-${c.amount_refunded}`,
      note: "Stripe",
      amount: (c.amount_refunded - (prev?.amount_refunded ?? 0)) / 100,
    },
  };
  // A pay link's payment names its lead: the refund goes on that lead, not on whoever shares the payer's address.
  // Stripe copies the intent's metadata onto its charge (docs.stripe.com/metadata), so the charge says which.
  const meta = c.metadata;
  const seal = meta?.ask && meta.lead ? await sealerFor(env) : null;
  if (seal && env.INBOX && meta?.lead) {
    const done = await onAskLead(env.INBOX, seal, meta.lead, { ...change, ask: meta.ask }).catch(logged("refund on ask lead", c.payment_intent));
    if (done === undefined) return text("Not logged.", 500);
    if (done !== "gone") return text("ok", 200);
  }
  if (!email) return text("ok", 200);
  const r = await recordLead(env, email, change);
  return r.status === "failed" ? text("Not logged.", 500) : text("ok", 200);
}
