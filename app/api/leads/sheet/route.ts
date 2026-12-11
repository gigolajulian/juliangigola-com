import { refuseWorker } from "@/lib/admin/vouch";
import { sealedStore } from "@/lib/kv";
import { syncSheet } from "@/lib/leads/sync/sheet-sync";
import { fileDrive } from "@/lib/leads/sync/drive-sync";
import { json, upstreamError } from "@/lib/http";

/* ── POST /api/leads/sheet: copy the lead desk to the Google Sheet ──
 * Called every ten minutes by the booking Worker's cron (`worker/index.ts`)
 * over its SITE service binding, with WORKER_KEY as the bearer. Anyone
 * else gets a 401. See `lib/leads/sync/sheet-sync.ts`. The same run files
 * leads into Drive (`lib/leads/sync/drive-sync.ts`); one failing never stops the other.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { env, seal, kv } = await sealedStore();
  const denied = await refuseWorker(request, env.WORKER_KEY);
  if (denied) return denied;
  if (!env.GCAL_OAUTH || !kv || !seal) return json({ error: "Not set up." }, 503);
  // Google's status only, never a token (`lib/google.ts`).
  const drive = await fileDrive(kv, seal, env.GCAL_OAUTH).catch(
    (e: unknown) => (console.error("drive filing", String(e)), "failed" as const),
  );
  try {
    return json({ sheet: await syncSheet(kv, seal, env.GCAL_OAUTH), drive });
  } catch (e) {
    return upstreamError("sheet", e, "Sheet sync failed.");
  }
}
