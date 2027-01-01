import { openLead, UNOPENABLE, writeLead } from "@/lib/leads/lead-store";
import { askFrom, askMail } from "@/lib/leads/ask-make";
import { payUrl } from "@/lib/leads/deposit-ask";
import { usd } from "@/lib/leads/invoice";
import { todayPT } from "@/lib/booking/engine";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";

/**
 * POST `{ lead, amount? | share?, for?, covers? }`: a deposit link on a lead that exists, for Claude's drafts token
 * (`DEPOSIT_ASK_PATH` in `lib/admin/access.ts`) and Julian's sign-in. No amount: `share` of the open quote, half by default.
 * Answers `{ ask, url, subject, text, again }`: the link and the Gmail draft's words, which the caller saves as a draft
 * (`/api/leads/draft`). `again`: an open link of that amount was there already and comes back unchanged.
 * Creates only. Taking a link back stays on the desk (`/api/leads/asks` PATCH); the webhook marks it paid.
 */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const body = await bodyOf(request);
  if (!body || typeof body.lead !== "string") return json({ error: "Which lead?" }, 400);
  const before = await openLead(g.kv, g.s, body.lead);
  if (before === undefined) return json({ error: UNOPENABLE }, 500);
  if (!before || before.trashedAt) return json({ error: "Gone." }, 404);
  const made = askFrom(before, body, todayPT());
  if ("error" in made) return json({ error: made.error }, 400);
  const { ask, again } = made;
  if (!again) {
    const event = { at: ask.at, kind: "edit" as const, note: `deposit link made by Claude, ${usd(ask.amount)}` };
    await writeLead(g.kv, g.s, body.lead, { ...before, asks: [...(before.asks ?? []), ask], events: [...before.events, event].slice(-50) }, before);
  }
  const url = payUrl(body.lead, ask.id);
  return json({ ask, url, subject: ask.for, text: askMail(before, ask, url), again, to: before.email });
}
