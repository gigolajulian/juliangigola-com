/* ── Muse's deal file ─────────────────────────────────────────────
 * `from-muse-leads-deal-<day>.json`: an array of { id, ig, deal }. Sets `deal` on leads that already exist, found by
 * their `ig` handle, and only where Julian has not set it by hand (`dealSet`). Never creates a lead, ignores unknown
 * keys and handles with no lead, and a second run changes nothing.
 * ─────────────────────────────────────────────────────────────── */

import { igIndex } from "@/lib/leads/dm-fold";
import { openLead, writeLead } from "@/lib/leads/lead-store";
import { dealOf, isDeal, type Deal } from "@/lib/leads/leads";
import { asRecord } from "@/lib/json";
import type { InboxKV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";

const MAX_ITEMS = 2000;

/** `set` changed, `same` already had it, `kept` Julian's own choice stays, `unknown` no lead has that handle, `bad` not usable. */
export type Dealt = { set: number; same: number; kept: number; unknown: number; bad: number };

export async function applyDeals(kv: InboxKV, seal: Sealer, raw: unknown): Promise<Dealt> {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_ITEMS) : [];
  const n: Dealt = { set: 0, same: 0, kept: 0, unknown: 0, bad: 0 };
  const byIg = await igIndex(kv, seal);
  const want = new Map<string, Deal>();
  for (const r of list) {
    const x = asRecord(r);
    const h = typeof x.ig === "string" ? x.ig.replace(/^@/, "").trim().toLowerCase() : "";
    if (!/^[a-z0-9._]{1,30}$/.test(h) || !isDeal(x.deal)) n.bad++;
    else want.set(h, x.deal);
  }
  for (const [h, deal] of want) {
    const id = byIg.get(h);
    const lead = id ? await openLead(kv, seal, id, "deal file open") : null;
    if (!id || !lead) n.unknown++;
    else if (lead.dealSet) n.kept++;
    else if (dealOf(lead) === deal) n.same++;
    else {
      await writeLead(kv, seal, id, { ...lead, deal });
      n.set++;
    }
  }
  return n;
}
