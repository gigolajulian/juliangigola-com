import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";
import { isRecord } from "@/lib/json";
import { cleanOwn, isOwnId, isOwnKind } from "@/lib/leads/own";
import { dropOwn, getOwn, listOwn, putOwn } from "@/lib/leads/own-store";

/* ── /api/leads/own: Julian's own lists (lib/leads/own.ts) ────────
 * GET ?kinds=todo,bag: `{ items: { todo: [...], bag: [...] } }`.
 * POST {kind, item, fields?}: that one item, new or changed, answered as stored: `{ item }`; 400 says what is missing. `fields`
 *   names what changed on this device: only those go over what is stored, so another device's change to the rest stays.
 * DELETE {kind, id}: that one item. Behind the /admin gate; nothing here writes to a client.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const kinds = [...new Set((new URL(request.url).searchParams.get("kinds") ?? "").split(","))];
  if (!kinds.every(isOwnKind)) return json({ error: "Unknown list." }, 400);
  const lists = await Promise.all(kinds.map(async (k) => [k, await listOwn(g.kv, g.s, k)] as const));
  return json({ items: Object.fromEntries(lists) });
}

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  if (!isOwnKind(b?.kind)) return json({ error: "Unknown list." }, 400);
  const sent = isRecord(b.item) ? b.item : {};
  const was = Array.isArray(b.fields) && isOwnId(sent.id) ? await getOwn(g.kv, g.s, b.kind, sent.id) : null;
  const item = cleanOwn(b.kind, was ? { ...was, ...Object.fromEntries((b.fields as unknown[]).map((f) => [String(f), sent[String(f)]])) } : sent);
  if ("error" in item) return json(item, 400);
  await putOwn(g.kv, g.s, b.kind, item);
  return json({ item });
}

export async function DELETE(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  if (!isOwnKind(b?.kind) || !isOwnId(b.id)) return json({ error: "Unknown item." }, 400);
  await dropOwn(g.kv, b.kind, b.id);
  return json({ ok: true });
}
