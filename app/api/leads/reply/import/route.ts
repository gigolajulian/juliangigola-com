import { getCloudflareContext } from "@opennextjs/cloudflare";
import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";
import { importTone, replyDesk, TONE_MAX, type ToneRow } from "@/lib/leads/reply/ingest";

/* POST `{ rows: [{ year, subject, text }] }`: Julian's older iCloud replies as tone examples for the drafts
   (`importTone` in `lib/leads/reply/ingest.ts`), at most TONE_MAX rows per call. Behind the /admin gate: run once
   from his signed-in browser, in batches. A repeat adds nothing. Off (404) unless REPLY_DESK is on.
   The rows are his own words only; the file stays on his PC and is never committed. */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const desk = replyDesk((await getCloudflareContext({ async: true })).env);
  if (!desk) return json({ error: "The reply desk is off." }, 404);
  const rows = (await bodyOf(request))?.rows;
  if (!Array.isArray(rows) || rows.length > TONE_MAX) return json({ error: `Send rows, ${TONE_MAX} at most.` }, 400);
  return json({ added: await importTone(desk, g.s, rows as ToneRow[]) });
}
