/* One Muse item folded into the leads (KV), shared by the file import and the suggestions picker.
 * `lib/leads/dm-import.ts` is the pure part; this reads and writes. */

import { dmLead, type DmItem } from "@/lib/leads/dm-import";
import { everyLead, isGone, openLead, writeLead } from "@/lib/leads/lead-store";
import type { Lead } from "@/lib/leads/leads";
import type { Sealer } from "@/lib/seal";
import type { InboxKV } from "@/lib/kv";

export type Fold = "added" | "updated" | "same" | "skipped" | "gone";

/** Handle (no @, lower case) to lead id, from every lead's `ig` field: how an item finds a lead filed under another address.
    shortcut: one read per lead (`everyLead`), built once per request; an index key if the desk outgrows a few hundred leads. */
export async function igIndex(kv: InboxKV, seal: Sealer): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (const l of await everyLead(kv, seal)) {
    const h = l.ig?.replace(/^@/, "").toLowerCase();
    if (h && !m.has(h)) m.set(h, l.id);
  }
  return m;
}

/**
 * `d` folded into its lead. `made`: each person as this run left them, so two items for one address fold in turn.
 * Writes only when `dry` is false. Never logs to the activity log, mails or pushes.
 */
export async function foldDm(kv: InboxKV, seal: Sealer, d: DmItem, made: Map<string, Lead>, dry: boolean, byIg?: Map<string, string>): Promise<{ status: Fold; id: string; match?: string }> {
  let id = await seal.id(d.email);
  if (await isGone(kv, seal, d.email)) return { status: "gone", id };
  let before = made.get(id) ?? (await openLead(kv, seal, id, "dm import open"));
  // Muse found their address after an earlier run filed them by handle: that lead takes it, not a second one.
  const byHandle = d.ig && d.email !== `ig:${d.ig}` ? await seal.id(`ig:${d.ig}`) : null;
  if (before === null && byHandle) {
    const had = made.get(byHandle) ?? (await openLead(kv, seal, byHandle, "dm import open"));
    if (had) [id, before] = [byHandle, had];
  }
  // The same person under a website address (or any other) whose lead names this handle: that lead takes it, not a second one.
  let match: string | undefined;
  const hit = before === null && d.ig ? byIg?.get(d.ig.slice(1)) : undefined;
  if (hit && hit !== id) {
    const had = made.get(hit) ?? (await openLead(kv, seal, hit, "dm import open"));
    if (had) [id, before, match] = [hit, had, had.dm ? undefined : had.name];
  }
  if (before === undefined) return { status: "skipped", id };
  const after = dmLead(before, d);
  if (!after) return { status: "same", id };
  made.set(id, after);
  if (!dry) await writeLead(kv, seal, id, after);
  return { status: before ? "updated" : "added", id, ...(match ? { match } : {}) };
}
