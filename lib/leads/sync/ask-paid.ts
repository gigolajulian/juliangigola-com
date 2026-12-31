import { readLead, recordLead } from "@/lib/leads/lead-store";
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
  if (!lead || !asked || !lead.email.includes("@")) {
    // Money came in for a lead or ask that is gone: never lost, hello@ is told and Stripe stops retrying.
    await alertAndLog(env, `Deposit paid, no lead: ${usd(amount)}`, [`Stripe payment ${pi.id} names lead ${id} and ask ${ask}, which are not on the desk.`], {
      log: { kind: "ask-orphan", booking: pi.id },
    }).catch(logged("ask orphan alert", pi.id));
    return true;
  }
  const r = await recordLead(
    env,
    lead.email,
    { event: { at: new Date().toISOString(), kind: "payment", ref: pi.id, note: "Deposit", amount }, ask },
    { known: true },
  );
  if (r.status === "failed") return false;
  // Same lead by address: findLead may land on the art director's client lead, which is the one that holds the ask.
  if (r.status === "written" && r.id !== id) console.error("ask paid: recorded on another lead", id, r.id);
  if (r.status === "written")
    await alertAndLog(
      env,
      `Deposit paid: ${lead.name}, ${usd(amount)}`,
      [`${lead.name} <${lead.email}> paid ${usd(amount)} for “${asked.for}”.`, asked.rest ? `Left after the shoot: ${usd(asked.rest)}.` : "", `Stripe: ${pi.id}`].filter(Boolean),
      { who: { name: lead.name, email: lead.email }, log: { kind: "ask-paid", booking: pi.id } },
    ).catch(logged("ask paid alert", pi.id));
  return true;
}
