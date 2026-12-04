import { everyLead } from "@/lib/leads/lead-store";
import { sealedGate } from "@/lib/admin/gate";
import { json } from "@/lib/http";

/* GET every invoice on every lead, newest first, for Money > Invoices and Today's overdue list, and every quote
   apart (`quotes`), so a quote is never counted as money owed. Trashed leads are left out. Behind the /admin gate. */

export const dynamic = "force-dynamic";

// shortcut: one KV get per lead; an invoice index if the desk ever holds thousands of leads.
export async function GET(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const seal = g.s;
  const leads = (await everyLead(g.kv, seal)).filter((l) => !l.trashedAt);
  const all = <T extends { at: string }>(pick: (l: (typeof leads)[number]) => T[] | undefined) =>
    leads.flatMap((l) => (pick(l) ?? []).map((i) => ({ ...i, lead: l.id, name: l.name }))).sort((a, b) => b.at.localeCompare(a.at));
  return json({ invoices: all((l) => l.invoices), quotes: all((l) => l.quotes) });
}
