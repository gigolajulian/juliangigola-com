/* ── re-sealing INBOX after a LEADS_KEY rotation ─────────────────────
 * The walk behind POST /api/leads/reseal (the steps are in lib/seal.ts,
 * SealKeys). One page of INBOX keys per call, so a call
 * stays well inside a Worker's subrequest limit; the answer carries the
 * cursor for the next page. Any value, and any string in a key's metadata,
 * shaped like a sealed box and opening only under LEADS_KEY_OLD is sealed
 * again under LEADS_KEY, with the same metadata and expiry. Anything else is
 * left exactly as it is. Without LEADS_KEY_OLD it changes nothing and doubles
 * as an audit: `unopenable` names rows no key opens.
 * ─────────────────────────────────────────────────────────────────── */

import type { InboxKV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";

/** Keys per call: at most three KV operations each (read, read again, write). */
export const RESEAL_PAGE = 100;
/** A row this close to its expiry is left to expire: KV refuses an expiry under a minute away. */
const EXPIRY_SLACK_S = 120;
/** How many unopenable names one answer lists. */
const NAMES_MAX = 50;

/** "<iv>.<ciphertext>": a 12-byte IV is 16 base64 characters. */
const SEALED = /^[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]+={0,2}$/;
export const looksSealed = (v: unknown): v is string => typeof v === "string" && SEALED.test(v);

export type ResealPage = {
  done: boolean;
  cursor?: string;
  checked: number;
  resealed: number;
  unopenable: string[];
};

type Listed = { name: string; metadata?: unknown; expiration?: number };

/** One field: the new box when only the old key opens it, null when it needs nothing, "bad" when no key opens it. */
async function again(s: Pick<Sealer, "reseal">, v: unknown): Promise<string | null | "bad"> {
  if (!looksSealed(v)) return null;
  try {
    return await s.reseal(v);
  } catch {
    return "bad";
  }
}

export async function resealPage(
  kv: InboxKV,
  s: Pick<Sealer, "reseal">,
  cursor: string | undefined,
  dry: boolean,
  now = Date.now(),
): Promise<ResealPage> {
  const listed = await kv.list({ cursor, limit: RESEAL_PAGE });
  const out: ResealPage = { done: listed.list_complete, checked: 0, resealed: 0, unopenable: [] };
  if (!listed.list_complete) out.cursor = listed.cursor;
  for (const k of listed.keys as Listed[]) {
    out.checked++;
    if (k.expiration && k.expiration - now / 1000 < EXPIRY_SLACK_S) continue;
    const value = await kv.get(k.name);
    if (value === null) continue;
    const meta = k.metadata && typeof k.metadata === "object" ? (k.metadata as Record<string, unknown>) : null;
    let bad = false;
    const newValue = await again(s, value);
    if (newValue === "bad") bad = true;
    let newMeta: Record<string, unknown> | null = null;
    for (const [field, v] of Object.entries(meta ?? {})) {
      const n = await again(s, v);
      if (n === "bad") bad = true;
      else if (n) (newMeta ??= { ...meta })[field] = n;
    }
    if (bad && out.unopenable.length < NAMES_MAX) out.unopenable.push(k.name);
    const resealedValue = newValue === "bad" ? null : newValue;
    const changed = resealedValue !== null || newMeta;
    if (!changed) continue;
    out.resealed++;
    if (dry) continue;
    // A desk write since the read wins: this row is left for the next walk rather than overwritten with the old copy.
    if ((await kv.get(k.name)) !== value) continue;
    await kv.put(k.name, resealedValue ?? value, {
      ...((newMeta ?? meta) ? { metadata: newMeta ?? meta } : {}),
      ...(k.expiration ? { expiration: k.expiration } : {}),
    });
  }
  return out;
}
