/* ── the inbox rows, sealed ──────────────────────────────────────
 * Each enquiry and booking also lands as a raw `msg:<ts>:<nonce>` row
 * (`enquiryKey`, lib/leads/enquiry.ts), the stored copy /admin's Inbox
 * and a lead's first message read. Sealed like a `lead:` row
 * (lib/seal.ts, LEADS_KEY):
 *   value      seal(enquiry)
 *   metadata   { at, type, read, s: seal(summary) }
 * `at`, `type` (the shoot type) and `read` stay plain: no person in them,
 * and the list can sort and count without opening a box. Name, email,
 * detail and the deposit link are only ever inside `s`. A summary too long
 * for KV's 1024 bytes of metadata is trimmed in `s` only; the value keeps
 * everything. A row with no `s` at all is opened from its value instead.
 *
 * Rows from before 2026-12-10 are plain JSON with the summary as plain
 * metadata. Every reader here still reads them; POST /api/inbox/seal seals
 * them in place (`sealPage`). Rotation needs nothing new: the re-seal walk
 * (lib/leads/reseal.ts) already re-seals any boxed value or metadata field.
 * Server only.
 * ─────────────────────────────────────────────────────────────── */

import type { InboxKV } from "@/lib/kv";
import { everyKey } from "@/lib/kv";
import type { Seal } from "@/lib/seal";
import { parseOr } from "@/lib/json";
import { summary, type Enquiry, type Summary } from "./enquiry";

/** What KV holds beside a sealed row. */
export type SealedMeta = { at: string; type: string; read: boolean; s?: string };

/** KV metadata holds 1024 bytes; the same margin the activity log keeps. */
const META_MAX = 1000;

/** A plain row is JSON; a sealed one is "<iv>.<ciphertext>", which never starts with "{". */
export const isPlainRow = (raw: string): boolean => raw.trimStart().startsWith("{");

/** The metadata for a row: the plain fields, and the summary sealed, trimmed when it would not fit. */
export async function sealedMeta(seal: Pick<Seal, "seal">, e: Enquiry): Promise<SealedMeta> {
  const base = { at: e.at, type: e.type, read: e.read };
  const full = summary(e);
  let s = await seal.seal(full);
  if (JSON.stringify({ ...base, s }).length > META_MAX)
    // The email is never cut: the privacy export and the lead import match on it.
    s = await seal.seal({ ...full, name: full.name.slice(0, 40), detail: full.detail?.slice(0, 60), deposit: undefined });
  // Still too long (a long address or wide characters): no summary at all, the list opens the value for this one row.
  return JSON.stringify({ ...base, s }).length > META_MAX ? base : { ...base, s };
}

/** Writes one row sealed, value and summary. */
export async function putEnquiry(kv: InboxKV, seal: Pick<Seal, "seal">, key: string, e: Enquiry): Promise<void> {
  await kv.put(key, await seal.seal(e), { metadata: await sealedMeta(seal, e) });
}

/** One row's value, opened: null when the key is gone. Throws when it will not open or parse (sealed without a sealer,
    or under a key neither LEADS_KEY nor LEADS_KEY_OLD is). */
export async function openEnquiry<T extends Enquiry = Enquiry>(raw: string, seal: Pick<Seal, "open"> | null): Promise<T> {
  if (isPlainRow(raw)) {
    const plain = parseOr<T | null>(raw, null);
    if (!plain) throw new Error("inbox row unreadable");
    return plain;
  }
  if (!seal) throw new Error("inbox row sealed, LEADS_KEY unset");
  return seal.open<T>(raw);
}

export async function readEnquiry<T extends Enquiry = Enquiry>(kv: InboxKV, seal: Pick<Seal, "open"> | null, key: string): Promise<T | null> {
  const raw = await kv.get(key);
  return raw === null ? null : openEnquiry<T>(raw, seal);
}

/** A row as the list shows it: its key and summary. `sealed`: it could not be opened, so only the plain fields show. */
export type InboxListRow = Summary & { key: string; sealed?: true };

/** One listed key's summary: plain metadata as it was, sealed metadata opened, a missing summary read from the value.
    Never throws: a row that will not open lists with its time and type only. */
async function rowOf(kv: InboxKV, seal: Pick<Seal, "open"> | null, k: { name: string; metadata?: unknown }): Promise<InboxListRow> {
  const m = (k.metadata && typeof k.metadata === "object" ? k.metadata : {}) as Partial<Summary & SealedMeta>;
  // Plain metadata from before sealing: it carries the email.
  if (typeof m.email === "string") return { ...(m as Summary), key: k.name };
  // The plain fields win over the sealed summary only where the metadata has them (it is written with both).
  const plain = Object.fromEntries((["at", "type", "read"] as const).filter((f) => m[f] !== undefined).map((f) => [f, m[f]]));
  try {
    const opened = m.s && seal ? await seal.open<Summary>(m.s) : summary((await readEnquiry(kv, seal, k.name))!);
    return { ...opened, ...plain, key: k.name };
  } catch (e) {
    console.error("inbox row will not open", k.name, String(e));
    return { id: "", name: "", email: "", at: "", type: "", read: false, ...plain, key: k.name, sealed: true };
  }
}

/** Every row's summary, oldest first (the key starts with the time). */
export async function inboxRows(kv: InboxKV, seal: Pick<Seal, "open"> | null): Promise<InboxListRow[]> {
  const keys: { name: string; metadata?: unknown }[] = [];
  for await (const k of everyKey<unknown>(kv, "msg:")) keys.push(k);
  return Promise.all(keys.map((k) => rowOf(kv, seal, k)));
}

/* ── the one-off migration ────────────────────────────────────────
 * POST /api/inbox/seal: one page of `msg:` rows per call, each plain one
 * sealed in place under the same key. Idempotent: a sealed row is skipped.
 * Counts only, never a name. One KV write per row sealed.
 * ─────────────────────────────────────────────────────────────── */

/** Rows per call: a read, a read again and a write each, inside a Worker's subrequest limit. */
export const SEAL_PAGE = 100;

export type SealPage = { done: boolean; cursor?: string; checked: number; sealed: number; unreadable: number };

export async function sealPage(kv: InboxKV, seal: Pick<Seal, "seal">, cursor: string | undefined, dry: boolean): Promise<SealPage> {
  const listed = await kv.list({ prefix: "msg:", cursor, limit: SEAL_PAGE });
  const out: SealPage = { done: listed.list_complete, checked: 0, sealed: 0, unreadable: 0 };
  if (!listed.list_complete) out.cursor = listed.cursor;
  for (const k of listed.keys as { name: string; expiration?: number }[]) {
    out.checked++;
    const raw = await kv.get(k.name);
    if (raw === null || !isPlainRow(raw)) continue;
    // The value is the whole record; plain metadata may be missing or stale, so the summary is rebuilt from it.
    const e = parseOr<Enquiry | null>(raw, null);
    if (!e || typeof e.at !== "string") {
      out.unreadable++;
      continue;
    }
    out.sealed++;
    if (dry) continue;
    // A write since the read (marked read from /admin) wins: left for the next call.
    if ((await kv.get(k.name)) !== raw) continue;
    await kv.put(k.name, await seal.seal(e), {
      metadata: await sealedMeta(seal, e),
      ...(k.expiration ? { expiration: k.expiration } : {}),
    });
  }
  return out;
}
