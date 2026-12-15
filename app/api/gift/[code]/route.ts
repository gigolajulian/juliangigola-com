import { getCloudflareContext } from "@opennextjs/cloudflare";
import { giftsOn, isLiveKey, normCode, spentWhy } from "@/lib/booking/gift";
import { lockOp } from "@/lib/lock/client";
import { EVENTS } from "@/lib/booking/rules";
import { json, limited } from "@/lib/http";

/* ── is this gift code good ────────────────────────────────────────
 * The redeem field asks before the deposit step: `{ valid, cents, expires, sessionType, kind, label }`, or `{ valid: false, reason }`.
 * Never who bought it or for whom. Rate limited per address, since a code is the only secret.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { env } = await getCloudflareContext({ async: true });
  if (!giftsOn(env)) return json({ error: "Gifts are off." }, 503);
  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "giftcode", request);
  if (slow) return slow;

  const code = normCode((await params).code);
  if (!code) return json({ valid: false, reason: "none" });
  const { gift } = await lockOp(env, "giftRead", code).catch(() => ({ gift: undefined }));
  if (gift === undefined) return json({ error: "Could not check the code. Try again." }, 502);
  const why = spentWhy(gift, Date.now(), isLiveKey(env.STRIPE_SECRET_KEY));
  return json(why || !gift ? { valid: false, reason: why ?? "none" } : {
          valid: true,
          cents: gift.cents,
          expires: gift.expires,
          sessionType: gift.sessionType ?? null,
          kind: gift.kind ?? "deposit",
          label: (gift.sessionType && EVENTS[gift.sessionType]?.title) || null,
        });
}
