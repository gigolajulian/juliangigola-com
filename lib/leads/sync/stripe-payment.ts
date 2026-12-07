import { recordLead } from "@/lib/leads/lead-store";
import { stripe } from "@/lib/stripe";
import { statusOf } from "@/lib/http";

export type PaymentIntent = {
  id: string;
  amount?: number;
  amount_received?: number;
  receipt_email?: string | null;
  latest_charge?: string | null;
  description?: string | null;
  metadata?: { [k: string]: string };
};

/** Every other payment on the account (invoices, payment links) is never refunded here, only logged on the client's lead
 * and matched to an invoice. Proof checkouts log themselves (`lib/proofs/submit.ts`), with the client's address.
 * The address: `receipt_email`, else the charge's billing details (Checkout and Payment Links keep it there).
 * A payer who is not a lead yet becomes one: they are a client now. False when it should be tried again: the charge
 * lookup or the lead write failed (the webhook answers 500 and Stripe retries; the ref keeps a retry to one line). */
export async function logPayment(env: CloudflareEnv, secretKey: string, pi: PaymentIntent): Promise<boolean> {
  const email = pi.metadata?.proof
    ? null
    : pi.receipt_email ||
      (pi.latest_charge
        ? await stripe(secretKey, `/charges/${pi.latest_charge}`).then(
            (c) => (c as { billing_details?: { email?: string | null } }).billing_details?.email ?? null,
            // Stripe down or no answer: retry. A refused lookup (4xx) never changes, so it is logged without an address.
            (e: unknown) => {
              const s = statusOf(e);
              return s && s < 500 ? null : undefined;
            },
          )
        : null);
  if (email === undefined) return false;
  if (!email) return true;
  const said = `${pi.description ?? ""} ${pi.metadata?.invoice ?? ""}`;
  const r = await recordLead(env, email, {
    event: {
      at: new Date().toISOString(),
      kind: "payment",
      ref: pi.id,
      note: pi.description ?? "Stripe",
      amount: (pi.amount_received ?? pi.amount ?? 0) / 100,
    },
    settles: true,
    invoiceNo: said.match(/\b\d{4}(?:-\d+)?\b/)?.[0],
  });
  return r.status !== "failed";
}
