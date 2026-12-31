import { getCloudflareContext } from "@opennextjs/cloudflare";
import { keepFound } from "@/lib/leads/found";
import { formSource } from "@/lib/leads/source";
import { SMALL_BODY, bodyOf, json, limited, upstreamError } from "@/lib/http";

/* ── POST /api/booking/<id>/found {found}: "How did you find me?" ──
 * One tap on the booked screen; "" takes it back. The booking's random id, which only that screen and the client's
 * mail carry, is the key: it can set one of five answers for a day and reads nothing. See `lib/leads/found.ts`.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { env } = await getCloudflareContext({ async: true });
  const { id } = await params;
  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "found", request, id);
  if (slow) return slow;
  const body = (await bodyOf(request, SMALL_BODY)) ?? {};
  const answer = body.found === "" ? "" : formSource(body.found);
  if (answer === undefined || !/^[\w-]{16}$/.test(id)) return json({ error: "Nothing to save." }, 400);
  try {
    return (await keepFound(env, id, answer)) ? json({ ok: true }) : json({ error: "Nothing to save." }, 404);
  } catch (e) {
    return upstreamError("found", e, "That did not save. Try again.");
  }
}
