import { ingest } from "@/lib/leads/dm-suggest";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";

/**
 * POST `{ items }`: Muse's Instagram list (`lib/leads/dm-import.ts`) held as suggestions, never as leads
 * (`lib/leads/dm-suggest.ts`). Answers `{ held, imported, dismissed, gone, bad }`. Sits under /api/admin so the
 * Access app already covers it for the local sync script's service token (`DM_SUGGEST_PATH` in `lib/admin/access.ts`).
 * Repeating a file holds nothing twice.
 */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const given = await bodyOf(request);
  if (!Array.isArray(given?.items)) return json({ error: "No list of leads." }, 400);
  return json(await ingest(g.kv, g.s, given.items));
}
