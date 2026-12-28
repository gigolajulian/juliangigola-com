/* His own lists (own.ts) in INBOX, sealed with LEADS_KEY: one key per item, `own:<kind>:<id>`, so two devices adding at once never
 * overwrite each other's list. The sealed item is in the key's metadata too when it fits, and one list then reads them all. */
import { everyKey, type InboxKV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";
import { logged } from "@/lib/utils";
import type { OwnKind, OwnKinds } from "./own";

const prefix = (kind: OwnKind) => `own:${kind}:`;
/** KV metadata holds 1024 bytes as JSON. */
const META_MAX = 1000;

export async function listOwn<K extends OwnKind>(kv: InboxKV, s: Pick<Sealer, "open">, kind: K): Promise<OwnKinds[K][]> {
  const out: OwnKinds[K][] = [];
  for await (const k of everyKey<{ s?: string }>(kv, prefix(kind))) {
    const sealed = k.metadata?.s ?? (await kv.get(k.name));
    // One that will not open (a rotated LEADS_KEY) is logged and left out; the rest still show.
    const item = sealed ? await s.open<OwnKinds[K]>(sealed).catch(logged("own item skipped", k.name)) : null;
    if (item) out.push(item);
  }
  return out;
}

/** The private rates a reply draft may quote, one a line; undefined for none. The rest are left out here, so the model never
    reads them. A list that cannot be read drafts without any. */
export const ratesForDrafts = (kv: InboxKV, s: Pick<Sealer, "open">) =>
  listOwn(kv, s, "rate").then(
    (all) =>
      all
        .filter((r) => r.reply)
        .map((r) => `${r.name}: $${r.price.toLocaleString("en-US")}${[r.length, r.photos].filter(Boolean).map((x) => `, ${x}`).join("")}.`)
        .join("\n") || undefined,
    logged("rates for drafts"),
  );

export async function getOwn<K extends OwnKind>(kv: InboxKV, s: Pick<Sealer, "open">, kind: K, id: string): Promise<OwnKinds[K] | null> {
  const sealed = await kv.get(prefix(kind) + id);
  return sealed ? s.open<OwnKinds[K]>(sealed).catch(logged("own item replaced", id)).then((v) => v ?? null) : null;
}

export async function putOwn<K extends OwnKind>(kv: InboxKV, s: Pick<Sealer, "seal">, kind: K, item: OwnKinds[K]) {
  const sealed = await s.seal(item);
  await kv.put(prefix(kind) + item.id, sealed, JSON.stringify({ s: sealed }).length <= META_MAX ? { metadata: { s: sealed } } : undefined);
}

export const dropOwn = (kv: InboxKV, kind: OwnKind, id: string) => kv.delete(prefix(kind) + id);
