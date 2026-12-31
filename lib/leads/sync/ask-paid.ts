import { readLead, writeLead } from "@/lib/leads/lead-store";
import { mailable } from "@/lib/leads/lead-crm";
import { applyLeadEvent, type Change } from "@/lib/leads/leads";
import type { Sealer } from "@/lib/seal";
import type { InboxKV } from "@/lib/kv";
import { stripe } from "@/lib/stripe";
import { alertAndLog } from "@/lib/leads/hello-log";
import { sealerFor } from "@/lib/seal";
import { usd } from "@/lib/leads/invoice";
import { logged } from "@/lib/utils";
import type { PaymentIntent } from "./stripe-payment";

/** A change for the lead a pay link names, written by that id (never looked up by address: an Instagram or phone lead has
 * none, and another lead may share the payer's), once per event ref. Used by the webhook, refunds and the Stripe import. */
export async function onAskLead(kv: InboxKV, seal: Sealer, id: string, c: Change): Promise<"written" | "had" | "gone"> {
  const lead = await readLead(kv, seal, id);
  if (!lead) return "gone";
  if (lead.events.some((e) => e.kind === c.event.kind && e.ref === c.event.ref)) return "had";
  await writeLead(kv, seal, id, applyLeadEvent(lead, lead.email, c), lead);
  return "written";
}

/** Closes the ask's Checkout sessions still open (a tab left open, a second visit), once it is paid or taken back.
 * Best effort: a session it misses closes by itself within the hour (`expires_at`). */
export async function expireAskSessions(key: string, ask: string): Promise<void> {
  type Page = { data?: { id: string; metadata?: { ask?: string } }[]; has_more?: boolean };
  let after = "";
  // shortcut: pages through every open session (Stripe has no metadata filter); a session index if there are ever thousands open.
  for (let i = 0; i < 20; i++) {
    const r = (await stripe(key, `/checkout/sessions?status=open&limit=100${after ? `&starting_after=${after}` : ""}`)) as Page;
    const data = r.data ?? [];
    await Promise.all(data.filter((s) => s.metadata?.ask === ask).map((s) => stripe(key, `/checkout/sessions/${s.id}/expire`, {}, `expire-${s.id}`)));
    if (!r.has_more || !data.length) return;
    after = data.at(-1)!.id;
  }
}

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
  if (env.STRIPE_SECRET_KEY) await expireAskSessions(env.STRIPE_SECRET_KEY, ask).catch(logged("ask paid: expire", ask));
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
      { who: mailable(lead.email) ? { name: lead.name, email: lead.email } : undefined, log: { kind: "ask-paid", booking: pi.id } },
    ).catch(logged("ask paid alert", pi.id));
  return true;
}
