import { settle, suggestions } from "@/lib/leads/dm-suggest";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";

/**
 * The Instagram suggestions the desk shows (`lib/leads/dm-suggest.ts`).
 * GET: `{ suggestions: [{ id, item }] }`, newest message first.
 * POST `{ pick?, drop? }`: ids imported as leads, ids dismissed for good. Answers the counts.
 */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  return json({ suggestions: await suggestions(g.kv, g.s) });
}

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const given = await bodyOf(request);
  if (!given) return json({ error: "Nothing to do." }, 400);
  return json(await settle(g.kv, g.s, given.pick, given.drop));
}
