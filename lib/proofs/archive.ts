/* ── archived galleries off R2 ────────────────────────────────────
 * Archive (desk) hides a gallery and shuts its link. `ARCHIVE_DAYS` later
 * the daily job (`/api/proof/daily`) deletes every file under its R2
 * prefixes and stamps `purgedAt`. Only web copies live in R2: originals
 * stay in Lightroom. The record stays, so picks, opens and money still
 * add up. Julian OK'd the auto-removal on 2026-12-04.
 * ─────────────────────────────────────────────────────────────── */

import { filePrefixes, purgeAt, type Proof } from "@/lib/proofs/proof-model";
import { readProof, writeProof } from "@/lib/proofs/proof-store";
import type { ProofBindings } from "@/lib/proofs/actions";
import { dropKeys } from "@/lib/proofs/actions";

/** Galleries purged in one run: each costs a read, a few lists, a delete and a write, under the Workers subrequest cap. */
export const PURGE_PER_RUN = 5;

export const purgeDue = (p: Pick<Proof, "archivedAt" | "purgedAt">, now = Date.now()) => !!p.archivedAt && !p.purgedAt && purgeAt(p) <= now;

/** Every key under the gallery's prefixes. */
async function keysOf(r2: ProofBindings["r2"], token: string): Promise<string[]> {
  const out: string[] = [];
  for (const prefix of filePrefixes(token)) {
    let cursor: string | undefined;
    do {
      const page = await r2.list({ prefix, cursor });
      out.push(...page.objects.map((o: { key: string }) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return out;
}

/**
 * Purge the archived galleries whose time is up, oldest archive first, at most `PURGE_PER_RUN`.
 * `dry` deletes and writes nothing and answers what would go. Each gallery is read again just
 * before its delete, so a Restore since the list wins.
 */
export async function purgeArchived(d: Pick<ProofBindings, "kv" | "s" | "r2">, proofs: Proof[], { now = Date.now(), dry = false } = {}) {
  const due = proofs
    .filter((p) => purgeDue(p, now))
    .sort((a, b) => a.archivedAt!.localeCompare(b.archivedAt!))
    .slice(0, PURGE_PER_RUN);
  const done: { token: string; name: string; files: number }[] = [];
  for (const old of due) {
    const p = await readProof(d.kv, d.s, old.token);
    if (!p || !purgeDue(p, now)) continue;
    const keys = await keysOf(d.r2, p.token);
    if (!dry) {
      await dropKeys(d.r2, keys);
      // Written after the delete: a failed write leaves it due, and tomorrow's run deletes nothing new and stamps it.
      await writeProof(d.kv, d.s, { ...p, purgedAt: new Date(now).toISOString() });
    }
    done.push({ token: p.token, name: p.name, files: keys.length });
  }
  return { purged: done, more: proofs.filter((p) => purgeDue(p, now)).length - due.length };
}
