import { gate } from "@/lib/admin/gate";
import { lockOp } from "@/lib/booking/engine";
import { json, upstreamError } from "@/lib/http";
import { mailState } from "@/lib/leads/mail/track";

/* ── GET /api/leads/track?t=<track>: one tracked email ───────────
 * Its record (drafted, sent, bounced), its raw opens and clicks, and the
 * state the desk will show (`mailState`: delivered after 10 min with no
 * bounce, an open only "likely"). `t` is a draft's `track` from
 * /api/leads/draft. Behind the /admin gate. Read by phase 3's desk line.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  const t = new URL(request.url).searchParams.get("t") ?? "";
  if (!/^[0-9a-f]{24}$/.test(t)) return json({ error: "Which email? ?t=<track>" }, 400);
  try {
    const { record, hits } = await lockOp(g.env, "mailRead", t);
    if (!record) return json({ error: "No such tracked email." }, 404);
    return json({ record, hits, state: mailState(record, hits) });
  } catch (e) {
    return upstreamError("track: read", e, "Can't read tracking right now.");
  }
}
