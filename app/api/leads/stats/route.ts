import { everyLead } from "@/lib/leads/lead-store";
import { readMaster } from "@/lib/leads/activity-log";
import { ledger, stats } from "@/lib/leads/lead-crm";
import { sealedGate } from "@/lib/admin/gate";
import { json } from "@/lib/http";

/* GET the desk's numbers (`stats`, `lib/leads/lead-crm.ts`). Behind the /admin gate. */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const seal = g.s;
  const [leads, master] = await Promise.all([everyLead(g.kv, seal), readMaster(g.kv, seal)]);
  const now = Date.now();
  // `ledger`: every payment and its totals, for Money (`components/leads/money.tsx`).
  return json({ stats: stats(leads, now, master), ledger: ledger(leads, now, master) });
}
