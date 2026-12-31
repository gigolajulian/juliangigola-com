import { findLead, writeLead, isGone, type LeadStore } from "@/lib/leads/lead-store";
import { sealerFor } from "@/lib/seal";
import { bookingSource, foundSource } from "@/lib/leads/source";
import { lockOp, type LockEnv } from "@/lib/lock/client";
import { everyKey } from "@/lib/kv";

/* ── "How did you find me?" on the booked screen ──────────────────
 * The tap is kept under its booking (`app/api/booking/[id]/found`), and the ten-minute run folds it into the lead
 * (`app/api/leads/abandon`). Never straight onto the lead: a lead is read, folded and written with no lock, and the
 * booking's own lines are still landing in those seconds, so a quick tap could drop the booking off it.
 * ─────────────────────────────────────────────────────────────── */

type FoundEnv = LeadStore & LockEnv;
const PREFIX = "found:";
/** How long after booking the question takes an answer. */
export const FOUND_OPEN_MS = 864e5;
/** An answer waits this long, past KV's 60 seconds of stale reads, before it goes on the lead. */
export const FOUND_WAIT_MS = 5 * 60e3;

/** Keeps the answer for booking `id`, or drops it ("" from a second tap). False when there is no such recent booking. */
export async function keepFound(env: FoundEnv, id: string, answer: string, now = Date.now()): Promise<boolean> {
  const { record } = await lockOp(env, "get", id);
  if (!env.INBOX || !record || now - Date.parse(record.at) > FOUND_OPEN_MS) return false;
  if (answer) await env.INBOX.put(PREFIX + id, answer, { metadata: { at: now }, expirationTtl: 7 * 86400 });
  else await env.INBOX.delete(PREFIX + id);
  return true;
}

/** Puts the waiting answers on their leads. One that fails is logged and stays for the next run. Returns how many were folded. */
export async function foldFound(env: FoundEnv, now = Date.now()): Promise<number> {
  const kv = env.INBOX;
  const seal = await sealerFor(env);
  if (!kv || !seal) return 0;
  let done = 0;
  try {
    for await (const k of everyKey<{ at?: number }>(kv, PREFIX)) {
      if (now - (k.metadata?.at ?? 0) < FOUND_WAIT_MS) continue;
      try {
        const answer = await kv.get(k.name);
        const { record } = await lockOp(env, "get", k.name.slice(PREFIX.length));
        if (answer && record && !(await isGone(kv, seal, record.email))) {
          const { id, lead } = await findLead(kv, seal, record.email);
          const source = lead && foundSource(lead.source, answer, bookingSource(record));
          if (lead && source !== lead.source) await writeLead(kv, seal, id, { ...lead, source: source ?? undefined });
        }
        await kv.delete(k.name);
        done++;
      } catch (e) {
        console.error("found answer", String(e));
      }
    }
  } catch (e) {
    console.error("found answers", String(e));
  }
  return done;
}
