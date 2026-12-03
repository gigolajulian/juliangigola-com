import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isIntentId, bookDeposit, verifyStripe } from "@/lib/booking/deposit";
import { isDeposit } from "@/lib/leads/deposit-terms";
import { recordLead } from "@/lib/leads/lead-store";
import { logPayment } from "@/lib/leads/sync/stripe-payment";
import { NO_STORE } from "@/lib/http";

/* ── Stripe's webhook ──────────────────────────────────────────────
 * The source of truth for a deposit: the card saying it paid proves
 * nothing, Stripe's signed `payment_intent.succeeded` does. On it the
 * time is booked through the lock, or the deposit refunded (`bookDeposit`). Only
 * the site's own intents (`isDeposit`); anything else is left alone.
 *
 * Signed with STRIPE_WEBHOOK_SECRET; anything else is refused. Refuses
 * everything while either secret is unset. A 500 makes Stripe retry,
 * and a retry of a settled intent does nothing.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const text = (body: string, status: number) => new Response(body, { status, headers: NO_STORE });

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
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
    };
  };
  try {
    event = JSON.parse(body);
  } catch {
    return text("Not JSON.", 400);
  }
  if (event.type === "charge.refunded") return refunded(env, event.data?.object as Charge | undefined);
  if (event.type !== "payment_intent.succeeded") return text("ok", 200);

  const pi = event.data?.object;
  if (!pi?.id || !isIntentId(pi.id)) return text("No intent.", 400);
  if (!isDeposit(pi)) {
    await logPayment(env, env.STRIPE_SECRET_KEY, { ...pi, id: pi.id });
    return text("ok", 200);
  }
  // The whole env: a hand-picked copy once dropped LEADS_KEY, so no deposit reached the lead's log.
  const status = await bookDeposit(
    { ...env, INBOX: env.INBOX, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY },
    pi.id,
    pi.metadata,
    pi.amount_received ?? pi.amount,
    typeof pi.created === "number" ? pi.created * 1000 : undefined,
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
  refunds?: { data?: { amount?: number }[] };
};

/** A refund, from the site or by hand in the dashboard, on the client's activity log. A full refund shares the
 * site's own ref (`refund-<intent>`), so a cancel's refund is never logged twice; a partial one is keyed by the running total. */
async function refunded(env: CloudflareEnv, c: Charge | undefined) {
  const email = c?.receipt_email || c?.billing_details?.email;
  if (!c?.payment_intent || !email || !c.amount_refunded) return text("ok", 200);
  const full = c.amount_refunded >= (c.amount ?? Infinity);
  await recordLead(env, email, {
    event: {
      at: new Date().toISOString(),
      kind: "refund",
      ref: full ? `refund-${c.payment_intent}` : `refund-${c.payment_intent}-${c.amount_refunded}`,
      note: "Stripe",
      amount: (c.refunds?.data?.[0]?.amount ?? c.amount_refunded) / 100,
    },
  });
  return text("ok", 200);
}
