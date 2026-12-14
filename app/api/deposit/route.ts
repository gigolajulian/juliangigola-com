import { getCloudflareContext } from "@opennextjs/cloudflare";
import { liveHours, parseBooking } from "@/lib/booking/engine";
import { lockOp } from "@/lib/lock/client";
import { asRecord } from "@/lib/json";
import { amountOf, intentForm } from "@/lib/booking/deposit";
import { CURRENCY } from "@/lib/leads/deposit-terms";
import { openNow } from "@/lib/booking/slots";
import { PAYMENTS_DOWN, stripe } from "@/lib/stripe";
import { SMALL_BODY, bodyOf, json, limited, limitedFor, taken, upstreamError } from "@/lib/http";
import { sha256Hex } from "@/lib/token";

/* ── a deposit starts ──────────────────────────────────────────────
 * The card posts the booking it wants; this holds the time in the lock
 * (`holdOwn`: still open in hello@'s calendar, no one else paying for it)
 * and creates the session's PaymentIntent for the Payment Element, the
 * hold's id on its metadata so the webhook's booking can use the time. The amount is set here from the session, never taken from the request.
 * Off (503) until STRIPE_SECRET_KEY is set. See `lib/booking/deposit.ts`.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const HOLD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HELD = "Someone is booking this time. Pick another.";

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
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

  // The card sends one hold id per tab (`holdId` in deposit-step.tsx), so its own hold never blocks its retry.
  const asked = asRecord(raw).hold;
  const hold = typeof asked === "string" && HOLD_ID.test(asked) ? asked : crypto.randomUUID();
  // This taking of the hold only, so a late failure for an earlier intent never frees the retry's time.
  const take = crypto.randomUUID();
  try {
    const held = await lockOp(env, "hold", { id: hold, slug: b.slug, start: b.start, take }).catch((e: unknown) => {
      console.error("deposit hold", String(e));
      return null;
    });
    if (held && !held.ok) return held.reason === "held" ? json({ error: HELD, code: "held" }, 409) : taken();
    // No answer from the lock: the check it makes, without the hold. The webhook's refund still backs a clash.
    if (!held && !(await openNow(env.GCAL_OAUTH, b.slug, b.start, { kv: env.INBOX, hours: await liveHours(env) }))) return taken();
  } catch (e) {
    return upstreamError("deposit calendar", e, "Could not reach the calendar. Try again.");
  }

  try {
    const pi = await stripe(env.STRIPE_SECRET_KEY, "/payment_intents", intentForm(b, hold, take));
    return json({ clientSecret: pi.client_secret, intentId: pi.id, amount: amountOf(b.slug), currency: CURRENCY });
  } catch (e) {
    return upstreamError("deposit intent", e, PAYMENTS_DOWN);
  }
}
