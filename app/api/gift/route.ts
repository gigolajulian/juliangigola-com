import { getCloudflareContext } from "@opennextjs/cloudflare";
import { giftsOn } from "@/lib/booking/gift";
import { giftCents, giftForm, isGiftKind, isGiftSession } from "@/lib/booking/gift-flow";
import { CURRENCY } from "@/lib/leads/deposit-terms";
import { PAYMENTS_DOWN, stripe } from "@/lib/stripe";
import { SMALL_BODY, bodyOf, json, limited, limitedFor, upstreamError } from "@/lib/http";
import { sha256Hex } from "@/lib/token";
import { isEmail } from "@/lib/utils";

/* ── buying a gift ─────────────────────────────────────────────────
 * "Give a session": the session, the kind (its deposit or all of it) and the buyer's details in, a PaymentIntent out for the
 * Payment Element. The amount comes from the catalog (`giftCents`), never from the request. Stripe's webhook mints the code once it is paid (`lib/booking/gift-flow.ts`).
 * Off (503) unless GIFTS_ON is "1" and the key is a test key: `giftsOn`.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  if (!env.STRIPE_SECRET_KEY || !giftsOn(env)) return json({ error: "Gifts are off." }, 503);

  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "gift", request);
  if (slow) return slow;

  const raw = await bodyOf(request, SMALL_BODY);
  if (!raw) return json({ error: "Send the gift's details." }, 400);
  if (!isGiftSession(raw.sessionType)) return json({ error: "Pick a session to give." }, 400);
  if (!isGiftKind(raw.kind)) return json({ error: "Pick the deposit or the full session." }, 400);
  const cents = giftCents(raw.sessionType, raw.kind);
  if (!cents) return json({ error: "That session is not sold in full as a gift. Give its deposit instead." }, 400);
  const buyerName = text(raw.buyerName, 120);
  const buyerEmail = text(raw.buyerEmail, 200);
  const toName = text(raw.toName, 120);
  const toEmail = text(raw.toEmail, 200);
  const note = text(raw.note, 300);
  if (!buyerName) return json({ error: "Add your name." }, 400);
  if (!isEmail(buyerEmail)) return json({ error: "That email does not look right." }, 400);
  if (toEmail && !isEmail(toEmail)) return json({ error: "Their email does not look right." }, 400);
  const busy = await limitedFor(env.PUBLIC_WRITE_LIMIT, "gift", (await sha256Hex(buyerEmail.toLowerCase())).slice(0, 32));
  if (busy) return busy;

  try {
    const pi = await stripe(env.STRIPE_SECRET_KEY, "/payment_intents", giftForm({ sessionType: raw.sessionType, kind: raw.kind, cents, buyerName, buyerEmail, toName, toEmail, note }));
    return json({ clientSecret: pi.client_secret, intentId: pi.id, amount: cents, currency: CURRENCY, sessionType: raw.sessionType, kind: raw.kind });
  } catch (e) {
    return upstreamError("gift intent", e, PAYMENTS_DOWN);
  }
}
