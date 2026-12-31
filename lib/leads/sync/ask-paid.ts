import { readLead, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent } from "@/lib/leads/leads";
import { alertAndLog } from "@/lib/leads/hello-log";
import { sealerFor } from "@/lib/seal";
import { usd } from "@/lib/leads/invoice";
import { logged } from "@/lib/utils";
import type { PaymentIntent } from "./stripe-payment";

/** A payment from a pay link (`lib/leads/deposit-ask.ts`): its metadata names the lead and the ask, so it lands on that
 * lead whatever address paid. Logged as a "Deposit" payment, which later invoices take off (`depositOfLead`), the ask marked
 * paid and the lead moved to Confirmed (`applyLeadEvent`), then hello@ hears of it. False when Stripe should retry. */
export async function askPaid(env: CloudflareEnv, pi: PaymentIntent): Promise<boolean> {
  const id = pi.metadata?.lead ?? "";
  const ask = pi.metadata?.ask ?? "";
  const seal = await sealerFor(env);
  if (!seal || !env.INBOX) return false;
  const lead = await readLead(env.INBOX, seal, id).catch(logged("ask paid: lead", id));
  if (lead === undefined) return false;
  const amount = (pi.amount_received ?? pi.amount ?? 0) / 100;
  const asked = lead?.asks?.find((a) => a.id === ask);
  if (!lead || !asked) {
    // Money came in for a lead or ask that is gone: never lost, hello@ is told and Stripe stops retrying.
    await alertAndLog(env, `Deposit paid, no lead: ${usd(amount)}`, [`Stripe payment ${pi.id} names lead ${id} and ask ${ask}, which are not on the desk.`], {
      log: { kind: "ask-orphan", booking: pi.id },
    }).catch(logged("ask orphan alert", pi.id));
    return true;
  }
  // A retry of a payment already logged: nothing to do.
  if (lead.events.some((e) => e.kind === "payment" && e.ref === pi.id)) return true;
  // Written by the id the link names, never looked up by address: an Instagram or phone lead has none.
  const after = applyLeadEvent(lead, lead.email, { event: { at: new Date().toISOString(), kind: "payment", ref: pi.id, note: "Deposit", amount }, ask });
  try {
    await writeLead(env.INBOX, seal, id, after, lead);
  } catch (e) {
    logged("ask paid: write", pi.id)(e);
    return false;
  }
  // Money that should not have come in this way: he refunds it in Stripe.
  const odd = asked.paidAt
    ? "Deposit paid twice"
    : asked.canceledAt
      ? "Paid on a link you took back"
      : Math.abs(amount - asked.amount) > 0.005
        ? "Deposit paid, wrong amount"
        : "";
  await alertAndLog(
      env,
      `${odd || "Deposit paid"}: ${lead.name}, ${usd(amount)}`,
      [
        `${lead.name} paid ${usd(amount)} for “${asked.for}”.`,
        odd ? `Asked ${usd(asked.amount)}. Check it in Stripe and refund what is not owed.` : "",
        asked.rest ? `Left after the shoot: ${usd(asked.rest)}.` : "",
        `Stripe: ${pi.id}`,
      ].filter(Boolean),
      { who: lead.email.includes("@") ? { name: lead.name, email: lead.email } : undefined, log: { kind: "ask-paid", booking: pi.id } },
    ).catch(logged("ask paid alert", pi.id));
  return true;
}
