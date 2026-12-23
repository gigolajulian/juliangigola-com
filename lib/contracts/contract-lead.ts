/* A contract's step on its lead: the Contract paper status and a timeline line. Server only. */
import type { Sealer } from "@/lib/seal";
import type { InboxKV } from "@/lib/kv";
import { LEAD_RETRY_MS, readLead, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent, type LeadEvent, type Paper } from "@/lib/leads/leads";

/**
 * Never throws: the contract is already stored, and a lead that failed to update must not undo a signature.
 * One retry on a fresh read, as `recordLead` does: KV takes one write a second to a key, and a sign often lands
 * next to another write on the same lead.
 */
export async function contractStep(kv: InboxKV, s: Sealer, leadId: string, paper: Paper, event: LeadEvent) {
  const once = async () => {
    const before = await readLead(kv, s, leadId);
    if (!before) return null;
    // Sent is his own mail (a line, not news); Signed is from the client (news).
    const lead = { ...applyLeadEvent(before, before.email, { event }), contract: paper };
    // As written, with its new version: the desk takes it.
    return writeLead(kv, s, leadId, lead, before);
  };
  try {
    return await once();
  } catch (e) {
    console.error("contract lead, retrying", String(e));
  }
  await new Promise((go) => setTimeout(go, LEAD_RETRY_MS));
  try {
    return await once();
  } catch (e) {
    console.error("contract lead", String(e));
    return null;
  }
}
