import { getCloudflareContext } from "@opennextjs/cloudflare";
import { lockOp } from "@/lib/lock/client";
import { asRecord } from "@/lib/json";
import { SMALL_BODY, bodyOf, json, limited } from "@/lib/http";

/* ── a card left unpaid ────────────────────────────────────────────
 * The card posts its hold id (`holdId` in deposit-step.tsx) when the
 * visitor leaves the pay step without paying: back to pick another time,
 * or the tab closed (a beacon). The time opens again at once instead of
 * HOLD_MS later (`releaseHold`). Only the tab knows its id, so only it can
 * give its own time back. A paid intent still books: the webhook passes
 * the id, and the time is checked open again there.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const HOLD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "release", request);
  if (slow) return slow;
  const hold = asRecord(await bodyOf(request, SMALL_BODY)).hold;
  if (typeof hold !== "string" || !HOLD_ID.test(hold)) return json({ error: "Unknown hold." }, 400);
  const r = await lockOp(env, "release", hold).catch((e: unknown) => {
    console.error("release hold", String(e));
    return null;
  });
  // No lock: the hold lapses on its own.
  return json({ released: r?.released ?? false });
}
