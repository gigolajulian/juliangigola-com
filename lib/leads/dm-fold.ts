/* One Muse item folded into the leads (KV), shared by the file import and the suggestions picker.
 * `lib/leads/dm-import.ts` is the pure part; this reads and writes. */

import { dmLead, type DmItem } from "@/lib/leads/dm-import";
import { isGone, openLead, writeLead } from "@/lib/leads/lead-store";
import type { Lead } from "@/lib/leads/leads";
import type { Sealer } from "@/lib/seal";
import type { InboxKV } from "@/lib/kv";

export type Fold = "added" | "updated" | "same" | "skipped" | "gone";

/**
 * `d` folded into its lead. `made`: each person as this run left them, so two items for one address fold in turn.
 * Writes only when `dry` is false. Never logs to the activity log, mails or pushes.
 */
export async function foldDm(kv: InboxKV, seal: Sealer, d: DmItem, made: Map<string, Lead>, dry: boolean): Promise<{ status: Fold; id: string }> {
  let id = await seal.id(d.email);
  if (await isGone(kv, seal, d.email)) return { status: "gone", id };
  let before = made.get(id) ?? (await openLead(kv, seal, id, "dm import open"));
  // Muse found their address after an earlier run filed them by handle: that lead takes it, not a second one.
  const byHandle = d.ig && d.email !== `ig:${d.ig}` ? await seal.id(`ig:${d.ig}`) : null;
  if (before === null && byHandle) {
    const had = made.get(byHandle) ?? (await openLead(kv, seal, byHandle, "dm import open"));
    if (had) [id, before] = [byHandle, had];
  }
  if (before === undefined) return { status: "skipped", id };
  const after = dmLead(before, d);
  if (!after) return { status: "same", id };
  made.set(id, after);
  if (!dry) await writeLead(kv, seal, id, after);
  return { status: before ? "updated" : "added", id };
}
