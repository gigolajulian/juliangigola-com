/* ── Instagram leads held as suggestions ──────────────────────────
 * A small script on Julian's PC posts each new Muse file (`from-muse-leads-sync-<day>.json`) to
 * POST /api/admin/dm-suggest. Nothing becomes a lead there: each person not yet a lead, not dismissed and not
 * deleted is held sealed at `dmsug:<id>` (id = `seal.id(email)`), and the desk's pick list reads them from
 * /api/leads/import/suggest. He ticks some (they go through `foldDm`, the same fold as the file import) and
 * dismisses the rest (`dmno:<id>`, kept for good, so later files skip them too). Repeat files change nothing.
 * ─────────────────────────────────────────────────────────────── */

import { foldDm, igIndex } from "@/lib/leads/dm-fold";
import { parseDmItems, type DmItem } from "@/lib/leads/dm-import";
import type { Lead } from "@/lib/leads/leads";
import { everyKey, type InboxKV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";
import { logged } from "@/lib/utils";

type Held = { item: DmItem; match?: string };
const HELD = "dmsug:";
const DISMISSED = "dmno:";
/** A suggestion nobody picked fades after 60 days. */
const TTL = 60 * 86400;
/** Most the pick list opens at once (one KV read each). shortcut: a longer backlog shows as the first ones are handled. */
const SHOW = 40;

/** `match`: the name of a lead already on the desk that this person is (found by handle); importing adds to it, no second lead. */
export type Suggestion = { id: string; item: DmItem; match?: string };

/** What `ingest` did with a file: `held` new or refreshed, `imported` (already a lead, nothing to add), `dismissed`, `gone`, `bad`. */
export type Ingested = { held: number; imported: number; dismissed: number; gone: number; bad: number };

/** The people in `raw` held as suggestions, unless they are already leads, were dismissed or deleted for good. */
export async function ingest(kv: InboxKV, seal: Sealer, raw: unknown): Promise<Ingested> {
  const { items, skipped } = parseDmItems(raw);
  const n: Ingested = { held: 0, imported: 0, dismissed: 0, gone: 0, bad: skipped };
  const made = new Map<string, Lead>();
  const byIg = await igIndex(kv, seal);
  for (const d of items) {
    const id = await seal.id(d.email);
    if ((await kv.get(DISMISSED + id)) !== null) {
      n.dismissed++;
      continue;
    }
    // A dry fold answers "would this add anything?": same is already a lead, gone was deleted for good.
    const { status, match } = await foldDm(kv, seal, d, made, true, byIg);
    if (status === "gone") n.gone++;
    else if (status === "same") n.imported++;
    else if (status === "skipped") n.bad++;
    else {
      await kv.put(HELD + id, await seal.seal({ item: d, ...(match ? { match } : {}) }), { expirationTtl: TTL });
      n.held++;
    }
  }
  return n;
}

/** The suggestions waiting, newest message first. One that will not open (a rotated LEADS_KEY) is left out. */
export async function suggestions(kv: InboxKV, seal: Sealer): Promise<Suggestion[]> {
  const out: Suggestion[] = [];
  for await (const k of everyKey(kv, HELD)) {
    if (out.length >= SHOW) break;
    const raw = await kv.get(k.name);
    if (!raw) continue;
    const held = await seal.open<Held>(raw).catch(logged("dm suggestion open"));
    if (held) out.push({ id: k.name.slice(HELD.length), ...held });
  }
  return out.sort((a, b) => b.item.lastAt.localeCompare(a.item.lastAt));
}

/** Ids come from the client: only the 32 hex of `seal.id` name a key. */
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{32}$/.test(v);

/** `pick` imported as leads, `drop` dismissed for good. Answers how many of each took, and `failed` ones that would not open. */
export async function settle(kv: InboxKV, seal: Sealer, pick: unknown, drop: unknown) {
  const made = new Map<string, Lead>();
  const byIg = Array.isArray(pick) && pick.length ? await igIndex(kv, seal) : undefined;
  const n = { added: 0, updated: 0, same: 0, dismissed: 0, failed: 0 };
  for (const id of Array.isArray(pick) ? pick.filter(isId) : []) {
    const raw = await kv.get(HELD + id);
    const item = raw ? (await seal.open<Held>(raw).catch(logged("dm suggestion open")))?.item : null;
    if (!item) {
      n.failed++;
      continue;
    }
    const { status } = await foldDm(kv, seal, item, made, false, byIg);
    if (status === "added" || status === "updated" || status === "same") n[status]++;
    else n.failed++;
    // Whatever it answered, it is no longer a suggestion: a lead now, or one that will not come back.
    if (status !== "skipped") await kv.delete(HELD + id);
  }
  for (const id of Array.isArray(drop) ? drop.filter(isId) : []) {
    await kv.put(DISMISSED + id, "1");
    await kv.delete(HELD + id);
    n.dismissed++;
  }
  return n;
}
