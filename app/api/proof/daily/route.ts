import { refuseWorker } from "@/lib/admin/vouch";
import { sealedStore } from "@/lib/kv";
import type { Proof } from "@/lib/proofs/proof-model";
import { listProofs, readProof } from "@/lib/proofs/proof-store";
import { digestMail } from "@/lib/proofs/proof-mail";
import { purgeArchived } from "@/lib/proofs/archive";
import { alertHello } from "@/lib/email/hello-mail";
import { json } from "@/lib/http";
import { DAY_MS } from "@/lib/time-zone";
import { logged } from "@/lib/utils";

/* ── POST /api/proof/daily: the galleries' daily jobs ───────────────
 * Called by the booking Worker's hourly cron (`worker/index.ts`) at 9 AM
 * Pacific, with WORKER_KEY as the bearer. Two jobs:
 *  - the summary to hello@ for galleries set to "daily", from the last
 *    summary (or a day back) to now. The last run is its own KV key,
 *    never a field on the galleries: a write here must not race a
 *    client's picks.
 *  - archived galleries past `ARCHIVE_DAYS` come off R2 (`lib/proofs/archive.ts`),
 *    over every gallery, whatever the summary does.
 * `?dry` answers with the mail and what would be purged, and sends and deletes nothing.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";
const LAST = "proofdigest:last";

export async function POST(request: Request) {
  const { env, seal, kv } = await sealedStore();
  const denied = await refuseWorker(request, env.WORKER_KEY);
  if (denied) return denied;
  if (!kv || !seal) return json({ error: "Not set up." }, 503);
  const dry = new URL(request.url).searchParams.has("dry");
  const until = new Date().toISOString();
  const since = (await kv.get(LAST)) ?? new Date(Date.now() - DAY_MS).toISOString();
  // A gallery that will not open is logged and left out: one bad record never stops the summary.
  const all = (
    await Promise.all((await listProofs(kv)).map((x) => readProof(kv, seal, x.token).catch(logged("proof digest", x.token))))
  ).filter((p): p is Proof => !!p);
  const purge = env.PROOFS
    ? await purgeArchived({ kv, s: seal, r2: env.PROOFS }, all, { dry }).catch(logged("proof purge", "daily"))
    : undefined;
  const m = digestMail(
    all.filter((p) => p.notify === "daily" && !p.archivedAt),
    since,
    until,
  );
  if (dry) return json({ since, until, subject: m?.subject ?? null, text: m?.lines.join("\n") ?? null, purge: purge ?? null });
  const sent = m ? await alertHello(env.EMAIL, m.subject, m.lines) : false;
  // A failed send keeps the old mark, so tomorrow's summary still covers today.
  if (sent || !m) await kv.put(LAST, until);
  return json({ sent, ...(purge ? { purged: purge.purged.length } : {}) });
}
