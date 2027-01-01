import { newLink } from "@/lib/leads/ask-new";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";

/**
 * POST `{ lead, amount? | share?, for?, covers? }`: a deposit link on a lead that exists, for Claude's drafts token
 * (`DEPOSIT_ASK_PATH` in `lib/admin/access.ts`) and Julian's sign-in. No amount: `share` of the open quote, half by default.
 * Answers `{ ask, url, subject, text, again, to }`: the link and the Gmail draft's words, which the caller saves as a draft
 * (`/api/leads/draft`). `again`: an open link like it was there already and comes back unchanged.
 * Creates only. Taking a link back stays on the desk (`/api/leads/asks` PATCH); the webhook marks it paid.
 */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const body = await bodyOf(request);
  if (!body || typeof body.lead !== "string") return json({ error: "Which lead?" }, 400);
  const made = await newLink(g.kv, g.s, body.lead, body);
  return "error" in made ? json({ error: made.error }, made.status) : json(made);
}
