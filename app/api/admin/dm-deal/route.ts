import { applyDeals } from "@/lib/leads/dm-deal";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";

/**
 * POST `{ items }`: Muse's deal file (`lib/leads/dm-deal.ts`), `[{ id, ig, deal }]`, applied to leads that already
 * exist, matched by `ig`. Answers `{ set, same, kept, unknown, bad }`. Creates nothing; a lead Julian set by hand is kept.
 * Under /api/admin like `dm-suggest`, for the local sync script's token (`DM_DEAL_PATH` in `lib/admin/access.ts`).
 */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const given = await bodyOf(request);
  if (!Array.isArray(given?.items)) return json({ error: "No list of deals." }, 400);
  return json(await applyDeals(g.kv, g.s, given.items));
}
