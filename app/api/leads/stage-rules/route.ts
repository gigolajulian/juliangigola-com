import { cleanStageRules, readStageRules, stageRulesOn, writeStageRules } from "@/lib/leads/deal-rules";
import { gate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";

/* The checks a move to Confirmed makes: GET them, PUT `{ rules }` to save them whole. Not personal data, so plain JSON,
   as the templates are. Behind the /admin gate. */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  return json({ rules: await readStageRules(g.kv) });
}

export async function PUT(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  if (!stageRulesOn()) return json({ error: "Off." }, 404);
  const given = await bodyOf(request);
  if (!given) return json({ error: "Not JSON." }, 400);
  const rules = cleanStageRules(given.rules);
  await writeStageRules(g.kv, rules);
  return json({ rules });
}
