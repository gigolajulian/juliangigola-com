import { parseDmItems } from "@/lib/leads/dm-import";
import { foldDm, igIndex } from "@/lib/leads/dm-fold";
import type { Lead } from "@/lib/leads/leads";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";

/**
 * POST `{ dry?, items }`: the Instagram and Threads DM list Muse wrote (`lib/leads/dm-import.ts`) folded into leads.
 * Dry, it only counts: `added` and `updated` leads, `same` (already there), `skipped` (not usable, or a lead that will
 * not open) and `gone`. Only an explicit `dry: false` writes. Nothing is mailed or pushed, and nothing is logged to the
 * activity log (`writeLead` without `from`). A second run of the same file finds nothing to add.
 *
 * A lead deleted for good (Empty trash, or 30 days in it) leaves `gone:<id>` behind, so this does not bring it back.
 * An existing lead (a website one, or added by hand) gets only the new events and the facts it lacks, never a new stage.
 */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const given = await bodyOf(request);
  if (!Array.isArray(given?.items)) return json({ error: "No list of leads." }, 400);
  const dry = given.dry !== false;
  const seal = g.s;

  const { items, skipped: bad } = parseDmItems(given.items);
  // Each person as this run left them: two items for one address fold in turn, a dry run included.
  const made = new Map<string, Lead>();
  const n = { added: 0, updated: 0, same: 0, skipped: bad, gone: 0 };
  const byIg = await igIndex(g.kv, seal);
  for (const d of items) n[(await foldDm(g.kv, seal, d, made, dry, byIg)).status]++;
  return json({ dry, items: items.length, ...n });
}
