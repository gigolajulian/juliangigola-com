import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json, NO_STORE, SMALL_BODY } from "@/lib/http";
import { exportFileName, isEmpty, subjectExport } from "@/lib/admin/subject-export";
import { replyDesk } from "@/lib/leads/reply/ingest";
import { lockOp } from "@/lib/lock/client";

/* POST `{ email }` everything the site's own records hold about one address, as a JSON download, for a privacy
   request ("send me a copy of my data", PRIV-3). Read only. Behind the /admin gate. `lib/admin/subject-export.ts`.
   A POST body, never a query: request URLs land in Workers Logs (observability is on), and the address must not. */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const raw = (await bodyOf(request, SMALL_BODY))?.email;
  const email = typeof raw === "string" ? raw.trim() : "";
  if (!email || email.length > 200) return json({ error: "Which address?" }, 400);
  const now = new Date();
  const found = await subjectExport(g.kv, g.s, email, now, replyDesk(g.env)?.db);
  // The waitlist lives in the booking lock (`lib/booking/waitlist.ts`), not in these records; a lock that will not answer reads as none.
  const waiting = (await lockOp(g.env, "waitFor", email).catch(() => null))?.entries ?? [];
  if (isEmpty(found) && !found.unreadable.length && !waiting.length) return json({ error: "Nothing on record for that address." }, 404);
  return new Response(JSON.stringify(waiting.length ? { ...found, waitlist: waiting } : found, null, 2), {
    headers: {
      ...NO_STORE,
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${exportFileName(now)}"`,
    },
  });
}
