import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";
import { sealPage } from "@/lib/leads/inbox-store";

/* The one-off migration that seals the `msg:` rows written plain before 2026-12-10 (lib/leads/inbox-store.ts).
   POST `{ cursor?, dry? }` and call again with the answer's `cursor` until it says `done`. Dry unless the body says
   `dry: false`. Behind the /admin gate and refused without LEADS_KEY. Counts only, never a name. Safe to run again:
   a sealed row is skipped. One KV write per row sealed. */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const given = (await bodyOf(request)) ?? {};
  const cursor = typeof given.cursor === "string" && given.cursor ? given.cursor : undefined;
  return json(await sealPage(g.kv, g.s, cursor, given.dry !== false));
}
