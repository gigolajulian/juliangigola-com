import { dmLead, parseDmItems } from "@/lib/leads/dm-import";
import { isGone, openLead, writeLead } from "@/lib/leads/lead-store";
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
  let added = 0;
  let updated = 0;
  let same = 0;
  let skipped = bad;
  let gone = 0;
  for (const d of items) {
    if (await isGone(g.kv, seal, d.email)) {
      gone++;
      continue;
    }
    let id = await seal.id(d.email);
    let before = made.get(id) ?? (await openLead(g.kv, seal, id, "dm import open"));
    // Muse found their address after an earlier run filed them by handle: that lead takes it, not a second one.
    const byHandle = d.ig && d.email !== `ig:${d.ig}` ? await seal.id(`ig:${d.ig}`) : null;
    if (before === null && byHandle) {
      const had = made.get(byHandle) ?? (await openLead(g.kv, seal, byHandle, "dm import open"));
      if (had) [id, before] = [byHandle, had];
    }
    if (before === undefined) {
      skipped++;
      continue;
    }
    const after = dmLead(before, d);
    if (!after) {
      same++;
      continue;
    }
    if (before) updated++;
    else added++;
    made.set(id, after);
    if (!dry) await writeLead(g.kv, seal, id, after);
  }
  return json({ dry, items: items.length, added, updated, same, skipped, gone });
}
