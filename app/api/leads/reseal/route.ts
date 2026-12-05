import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";
import { resealPage } from "@/lib/leads/reseal";

/* Step 3 of rotating LEADS_KEY (lib/seal.ts SealKeys): POST `{ cursor?, dry? }` and call again with the answer's
   `cursor` until it says `done`. Behind the /admin gate. `dry: true` counts what would change and writes nothing. */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const given = (await bodyOf(request)) ?? {};
  const cursor = typeof given.cursor === "string" && given.cursor ? given.cursor : undefined;
  const page = await resealPage(g.kv, g.s, cursor, given.dry === true);
  return json({ ...page, rotating: !!g.env.LEADS_KEY_OLD });
}
