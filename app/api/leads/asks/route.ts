import { everyLead, openLead, UNOPENABLE, writeLead } from "@/lib/leads/lead-store";
import { addDays, cleanAsk, newAskId, OPEN_DAYS, type DepositAsk } from "@/lib/leads/deposit-ask";
import { todayPT } from "@/lib/booking/engine";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { expireAskSessions } from "@/lib/leads/sync/ask-paid";
import { logged } from "@/lib/utils";

/* ── deposits he asks for by link ─────────────────────────────────
 * GET: every ask on every lead, newest first, for Money > Deposits. Trashed leads are left out.
 * POST `{ lead, amount, for, covers, quote?, rest? }`: a new ask on that lead, open OPEN_DAYS. Answers the lead.
 * PATCH `{ lead, id, cancel }`: an ask taken back (true) or put back (false); a paid one never changes. Answers the lead.
 * The pay link is `payUrl` (`lib/leads/deposit-ask.ts`); the webhook marks it paid. Behind the /admin gate.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  // shortcut: one KV get per lead, as Invoices does; an ask index if the desk ever holds thousands of leads.
  const leads = (await everyLead(g.kv, g.s)).filter((l) => !l.trashedAt);
  const asks = leads
    .flatMap((l) => (l.asks ?? []).map((a) => ({ ...a, lead: l.id, name: l.name, email: l.email })))
    .sort((a, b) => b.at.localeCompare(a.at));
  return json({ asks });
}

async function onLead(request: Request, change: (asks: DepositAsk[], body: Record<string, unknown>) => DepositAsk[] | { error: string; status: number }) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const body = await bodyOf(request);
  if (!body || typeof body.lead !== "string") return json({ error: "Which lead?" }, 400);
  const before = await openLead(g.kv, g.s, body.lead);
  if (before === undefined) return json({ error: UNOPENABLE }, 500);
  if (!before) return json({ error: "Gone." }, 404);
  const asks = change(before.asks ?? [], body);
  if ("error" in asks) return json({ error: asks.error }, asks.status);
  const lead = await writeLead(g.kv, g.s, body.lead, { ...before, asks }, before);
  return json({ lead });
}

export const POST = (request: Request) =>
  onLead(request, (asks, body) => {
    const clean = cleanAsk(body);
    if ("error" in clean) return { ...clean, status: 400 };
    const today = todayPT();
    return [...asks, { id: newAskId(), at: new Date().toISOString(), until: addDays(today, OPEN_DAYS), ...clean }];
  });

export const PATCH = async (request: Request) => {
  const body = (await bodyOf(request.clone())) ?? {};
  const res = await onLead(request, (asks, body) => {
    const hit = asks.find((a) => a.id === body.id);
    if (!hit) return { error: "No such deposit.", status: 404 };
    if (hit.paidAt) return { error: "It is paid. Refund it in Stripe.", status: 409 };
    const cancel = body.cancel !== false;
    // Put back: open again for OPEN_DAYS from today, so an expired one can be sent again.
    return asks.map((a) =>
      a !== hit ? a : cancel ? { ...a, canceledAt: new Date().toISOString() } : { ...a, canceledAt: undefined, until: addDays(todayPT(), OPEN_DAYS), opened: (a.opened ?? 0) + 1 },
    );
  });
  // Taken back: a Stripe tab the client still has open closes now, not within the hour.
  if (res.ok && body.cancel !== false && typeof body.id === "string") {
    const key = (getCloudflareContext().env as CloudflareEnv).STRIPE_SECRET_KEY;
    if (key) await expireAskSessions(key, body.id).catch(logged("take back: expire", body.id));
  }
  return res;
};
