import { getCloudflareContext } from "@opennextjs/cloudflare";
import { parseWait, personOf } from "@/lib/booking/waitlist";
import { tokenOpens } from "@/lib/booking/manage-link";
import { lockOp } from "@/lib/lock/client";
import { NO_STORE, SMALL_BODY, bodyOf, json, limited, limitedFor, upstreamError } from "@/lib/http";

/* ── "Tell me when a date opens" (`lib/booking/waitlist.ts`) ───────
 * POST { email, slug, month?: "YYYY-MM" } leaves an address for one paid
 * session; the answer is { ok: true } whether or not the address was already
 * there, so the route never says who is on the list. When a time frees up
 * the address gets one email and the entry goes.
 * GET ?p=<person>&t=<token> is the link in that email: takes the address off
 * every list (a plain page, so a link scanner opening it only does what the
 * reader would). Public, rate limited per address and per person typed in.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "waitlist", request);
  if (slow) return slow;

  const parsed = parseWait(await bodyOf(request, SMALL_BODY));
  if (!parsed.ok) return json({ error: parsed.reason }, 400);
  const busy = await limitedFor(env.PUBLIC_WRITE_LIMIT, "waitlist", await personOf(parsed.email));
  if (busy) return busy;

  try {
    const { ok } = await lockOp(env, "waitAdd", { email: parsed.email, slug: parsed.slug, month: parsed.month });
    return ok ? json({ ok: true }) : json({ error: "The list is full right now. Try again later." }, 503);
  } catch (e) {
    return upstreamError("waitlist add", e, "Could not save that. Try again.");
  }
}

const PERSON = /^[0-9a-f]{32}$/;
const page = (text: string, status = 200) =>
  new Response(text, { status, headers: { ...NO_STORE, "content-type": "text/plain; charset=utf-8" } });

export async function GET(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const q = new URL(request.url).searchParams;
  const p = q.get("p") ?? "";
  if (!PERSON.test(p) || !(await tokenOpens(env.BOOKING_SECRET, `wl:${p}`, q.get("t"))))
    return page("This link is not valid. Reply to the email and I will take you off.", 401);
  const slow = await limited(env.PUBLIC_WRITE_LIMIT, "waitlist-off", request);
  if (slow) return slow;
  try {
    await lockOp(env, "waitForget", p);
  } catch (e) {
    console.error("waitlist forget", String(e));
    return page("Could not do that just now. Try again in a minute.", 502);
  }
  return page("Done. You are off the list, and I will not write about it again.");
}
