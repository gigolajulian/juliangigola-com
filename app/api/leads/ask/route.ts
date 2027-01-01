import { sealedGate } from "@/lib/admin/gate";
import { AskError, askClaude } from "@/lib/leads/ask";
import { openLead, UNOPENABLE } from "@/lib/leads/lead-store";
import { ratesForDrafts } from "@/lib/leads/own-store";
import { replyDesk } from "@/lib/leads/reply/ingest";
import { threadBodies } from "@/lib/leads/reply/thread";
import { bodyOf, json } from "@/lib/http";
import { logged } from "@/lib/utils";

/* ── Ask Claude ──────────────────────────────────────────────────
 * POST `{ id }`: the lead's next move from the Claude API (`lib/leads/ask.ts`), read from the lead as stored, never
 * from what the page sends. Answers `{ answer }`; saves nothing, sends nothing. Without ANTHROPIC_API_KEY it answers
 * 503 `{ code: "nokey" }` and calls nothing. Behind the /admin gate; Julian only (not the drafts token).
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  const id = typeof b?.id === "string" && b.id.length <= 128 ? b.id : null;
  if (!id) return json({ error: "Which lead?" }, 400);
  const key = g.env.ANTHROPIC_API_KEY;
  if (!key) return json({ error: "Ask Claude is not set up yet.", code: "nokey" }, 503);
  const lead = await openLead(g.kv, g.s, id);
  if (lead === undefined) return json({ error: UNOPENABLE }, 500);
  if (!lead) return json({ error: "Gone." }, 404);
  const desk = replyDesk(g.env);
  // The bodies are extra: without the reply desk it reads the lead's own history.
  const said = desk
    ? ((await Promise.all([id, ...(lead.people ?? []).map((p) => g.s.id(p.email))])
        .then((persons) => threadBodies(desk.db, g.s, persons))
        .catch(logged("ask: thread"))) ?? [])
    : [];
  try {
    const answer = await askClaude(key, lead, said, { rates: await ratesForDrafts(g.kv, g.s) });
    return json({ answer });
  } catch (e) {
    if (e instanceof AskError) return json({ error: e.message }, e.status);
    throw e;
  }
}
