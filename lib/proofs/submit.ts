import { alertHello } from "@/lib/email/hello-mail";
import { stripe } from "@/lib/stripe";
import { statusOf } from "@/lib/http";
import { logged } from "@/lib/utils";
import { recordLead } from "@/lib/leads/lead-store";
import { alertLines, proofUrl, receiptMail, sendClient } from "@/lib/proofs/proof-mail";
import { cardPrice, amountOwed, publicId, viewerKey, type Proof } from "@/lib/proofs/proof-model";
import { writeProof, writeViews } from "@/lib/proofs/proof-store";
import type { InboxKV as KV } from "@/lib/kv";
import type { Seal } from "@/lib/seal";

/* ── a client sends their selects ─────────────────────────────────
 * Nothing to pay: locked and mailed at once. A shoot balance or extras: a Stripe Checkout session
 * with inline line items ("Shoot balance", "Extra retouched frame" × extras), so
 * nothing is created in Stripe's catalog. The selects lock only once
 * Checkout reports paid, checked on the return page (and again on any later
 * visit while a session is pending). The amount always comes from the
 * stored record, never the request.
 * ─────────────────────────────────────────────────────────────── */

type Env = Pick<CloudflareEnv, "INBOX" | "LEADS_KEY" | "VAPID_KEY" | "CLIENT_EMAIL" | "EMAIL"> & { STRIPE_SECRET_KEY?: string };

/** Lock the selects and send both mails. */
export async function finalize(env: Env, kv: KV, s: Seal, p: Proof, paid?: Proof["paid"]): Promise<Proof> {
  const at = new Date().toISOString();
  let done: Proof = { ...p, submittedAt: at, checkout: undefined, ...(paid ? { paid } : {}) };
  // The copy goes to whoever sent them, which may not be the address the gallery went to.
  const to = done.submittedBy ?? done.email;
  const k = done.submittedBy && viewerKey(done.submittedBy);
  if (k && done.viewers?.[k]) {
    const v = done.viewers[k];
    const events = [...v.events, ...(paid ? [{ at, kind: "pay" as const }] : []), { at, kind: "send" as const }];
    done = { ...done, viewers: { ...done.viewers, [k]: { ...v, last: at, events } } };
  }
  await writeProof(kv, s, done);
  // The sender's "send" line lives with the other visits (`readViews`).
  if (k && done.viewers?.[k]) await writeViews(kv, s, done);
  // Stripe keeps the once-only mark, as it does for deposits: a later load with a stale record (the art director's
  // tab, a chat app's link preview) finds the session finalized and sends nothing twice (audit 8853ae1).
  // shortcut: read then write, so two loads in the same second could both send; a lock if that is ever seen.
  if (paid && env.STRIPE_SECRET_KEY)
    await stripe(env.STRIPE_SECRET_KEY, `/checkout/sessions/${paid.session}`, { "metadata[finalized]": "1" }).catch(
      logged("proof finalized mark", done.token),
    );
  if (to) {
    await recordLead(env, to, {
      // Keyed by the payment when there is one, so a repeat is the same line on the lead.
      event: {
        at,
        kind: "selects",
        ref: `selects:${done.token}:${paid?.session ?? at}`,
        note: `${done.selects.length} frames, ${done.name}`,
      },
    });
    // A shoot balance paid here settles its invoice; Stripe's webhook skips these (`metadata[proof]`).
    if (paid && !paid.pending && !paid.failed)
      await recordLead(env, to, {
        event: { at, kind: "payment", ref: paid.session, note: `Proofs, ${done.name}`, amount: paid.amount / 100 },
        settles: true,
      });
  }
  if (to) {
    const m = receiptMail(done);
    if (await sendClient(env.CLIENT_EMAIL, to, m)) {
      await writeProof(kv, s, (done = { ...done, receiptAt: new Date().toISOString() }));
      await recordLead(env, to, { event: { at, kind: "mail", note: m.subject, mail: { to: "client", kind: "proof-receipt" } } });
    }
  }
  const a = alertLines(done);
  // "off" silences even this one; every other setting keeps it instant.
  if (done.notify !== "off")
    await alertHello(env.EMAIL, a.subject, [...a.lines, "", proofUrl(publicId(done))], { who: to ? { name: to, email: to } : undefined, re: "Your selects" });
  return done;
}

const lines = (items: { name: string; qty: number; cents: number }[]) =>
  Object.fromEntries(
    items.flatMap((l, i) => [
      [`line_items[${i}][quantity]`, String(l.qty)],
      [`line_items[${i}][price_data][currency]`, "usd"],
      [`line_items[${i}][price_data][unit_amount]`, String(l.cents)],
      [`line_items[${i}][price_data][product_data][name]`, l.name],
    ]),
  );

/** Checkout for the balance and the extras: the session's URL. Bank first (ACH is 0.8% capped at $5, card 2.9% + 30c); card when the client picks it. */
export async function checkout(key: string, p: Proof, method: "bank" | "card" = "bank"): Promise<{ id: string; url: string }> {
  const card = method === "card";
  const x = amountOwed(p);
  const back = proofUrl(publicId(p));
  const list = cardPrice(x.cents);
  const what = [x.balance ? "Shoot balance" : "", x.n ? `${x.n} extra retouched ${x.n === 1 ? "frame" : "frames"}` : ""]
    .filter(Boolean)
    .join(" + ");
  // v2: the request gained payment_intent_data metadata; Stripe refuses an old key with new parameters.
  const tag = `proof2-${p.token}-${x.cents}-${p.selects.join(".")}`;
  // One list price on both receipts; bank gets it back as a discount.
  const off = card
    ? null
    : await stripe(
        key,
        "/coupons",
        { amount_off: String(list - x.cents), currency: "usd", duration: "once", max_redemptions: "1", name: "Paid by bank" },
        `${tag}-coupon`.slice(-255),
      ).catch((e) => (console.error("proof bank coupon", String(e)), null)); // the card checkout still opens
  if (!card && !off) return checkout(key, p, "card");
  const s = await stripe(
    key,
    "/checkout/sessions",
    {
      mode: "payment",
      "payment_method_types[0]": card ? "card" : "us_bank_account",
      ...lines([{ name: `${p.name}: ${what}`, qty: 1, cents: list }]),
      ...(off ? { "discounts[0][coupon]": String(off.id) } : {}),
      success_url: `${back}?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: back,
      "metadata[proof]": p.token,
      // On the payment too, so the webhook knows it is a proof payment.
      "payment_intent_data[metadata][proof]": p.token,
      "metadata[selects]": String(p.selects.length),
      ...((p.submittedBy ?? p.email) ? { customer_email: p.submittedBy ?? p.email } : {}),
    },
    `${tag}-${method}`.slice(-255),
  ).catch((e: unknown) => {
    // Pay by bank needs ACH Direct Debit switched on in the Stripe dashboard; card until it is.
    if (card) throw e;
    return null;
  });
  if (!s) return checkout(key, p, "card");
  // A reply without both would send the visitor to /undefined; the route answers it as an outage.
  if (typeof s.id !== "string" || typeof s.url !== "string") throw new Error("Stripe checkout session without id or url");
  return { id: s.id, url: s.url };
}

/** A Checkout session that is paid, for this gallery, for at least what the selects cost now. */
export async function paidFor(key: string, p: Proof, session: string): Promise<Proof["paid"] | null> {
  // A session already counted in `paid` never pays again, even replayed after a reopen.
  const counted = p.paid ? (p.paid.sessions ?? [p.paid.session]) : [];
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(session) || counted.includes(session)) return null;
  // The charge comes along, so a refunded payment is seen: Checkout keeps saying "paid" after a refund.
  const s = await stripe(key, `/checkout/sessions/${session}?expand[]=payment_intent.latest_charge`);
  const charge = (s.payment_intent as { latest_charge?: { amount_refunded?: number; refunded?: boolean } } | null)?.latest_charge;
  if (charge && (charge.refunded || (charge.amount_refunded ?? 0) > 0)) return null;
  const meta = s.metadata as Record<string, string> | undefined;
  // A bank payment comes back complete but unpaid: accepted, settling in about 4 business days. The selects lock now; recheckTransfer() follows it.
  const bank = s.status === "complete" && s.payment_status === "unpaid";
  // No amount is no payment: NaN would pass the `<` check and be stored as paid.
  const total = s.amount_total;
  if ((s.payment_status !== "paid" && !bank) || meta?.proof !== p.token || typeof total !== "number" || total < amountOwed(p).cents)
    return null;
  // Already finalized by an earlier visit (`finalize`): this record is stale.
  if (meta?.finalized === "1") return null;
  // Added to anything paid before the gallery was reopened.
  // A card payment carries Stripe's fee on top: only what was owed counts toward the balance and extras.
  return {
    session,
    sessions: [...counted, session],
    amount: (p.paid?.amount ?? 0) + Math.min(total, amountOwed(p).cents),
    at: new Date().toISOString(),
    ...(bank ? { pending: true } : {}),
  };
}

/** paidFor, with Stripe's silence told apart: a refused session (4xx) is null, no answer or a 5xx is "down". */
export const checkPaid = (key: string, p: Proof, session: string) =>
  paidFor(key, p, session).catch((e: unknown) => {
    const s = statusOf(e);
    return s && s < 500 ? null : ("down" as const);
  });

/** A settling bank payment, checked again: cleared, bounced, or still on its way. Null when nothing changed. */
export async function recheckTransfer(key: string, p: Proof): Promise<Proof | null> {
  if (!p.paid?.pending) return null;
  const s = await stripe(key, `/checkout/sessions/${p.paid.session}?expand[]=payment_intent`);
  if (s.payment_status === "paid") return { ...p, paid: { ...p.paid, pending: undefined } };
  const pi = s.payment_intent as { status?: string } | null;
  // Without an amount to take back, leave it settling: the next check tries again.
  if (typeof s.amount_total !== "number") return null;
  if (pi?.status === "requires_payment_method" || pi?.status === "canceled")
    return { ...p, paid: { ...p.paid, pending: undefined, failed: true, amount: Math.max(0, p.paid.amount - s.amount_total) } };
  return null;
}

/** recheckTransfer, written back, with a cleared payment put on the client's lead: finalize skipped it while it
 * settled, and Stripe's webhook skips proof payments. Keyed by the session, so a second check is the same line. */
export async function settleTransfer(env: Env, kv: KV, s: Seal, p: Proof): Promise<Proof> {
  const moved =
    env.STRIPE_SECRET_KEY && p.paid?.pending
      ? await recheckTransfer(env.STRIPE_SECRET_KEY, p).catch(logged("proof transfer recheck", p.token))
      : null;
  if (!moved?.paid) return p;
  const to = moved.submittedBy ?? moved.email;
  // The lead first: if it fails the gallery stays pending, so the next check tries both again.
  const r =
    to && !moved.paid.failed
      ? await recordLead(env, to, {
          event: {
            at: new Date().toISOString(),
            kind: "payment",
            ref: moved.paid.session,
            note: `Proofs, ${moved.name}`,
            amount: moved.paid.amount / 100,
          },
          settles: true,
        })
      : null;
  if (r?.status === "failed") return p;
  await writeProof(kv, s, moved);
  return moved;
}
