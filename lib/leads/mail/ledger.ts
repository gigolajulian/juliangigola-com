import type { Store } from "@/lib/lock/store";

/* ── campaign ledger and do-not-email, in the booking lock ───────
 * A campaign goes to each person once (MAIL PROTO PLAN-campaigns.md). The
 * claim for `campaign:<id>:<address>` is taken inside the lock's queue
 * before Gmail is called, so two batches, a retry or the same person on two
 * leads still make one draft. A draft that fails gives the claim back, so the
 * person can be tried again. `nomail:<address>` is the do-not-email flag every
 * batch reads. Addresses arrive canonical (`canonicalEmail`) from the caller.
 * Released and cleared keys hold null: the lock's Store has no delete.
 * ─────────────────────────────────────────────────────────────── */

export type Claim = { at: string; draftId?: string };
export type LedgerRow = Claim & { to: string };

const claimKey = (campaign: string, to: string) => `campaign:${campaign}:${to}`;
const NOMAIL = "nomail:";

/** Takes the person for this campaign, unless someone already has. Run inside the lock's queue. */
export async function claimCampaign(store: Store, campaign: string, to: string, at: string) {
  const k = claimKey(campaign, to);
  const had = await store.get<Claim | null>(k);
  if (had) return { ok: false, claim: had };
  const claim = { at };
  await store.put(k, claim);
  return { ok: true, claim };
}

/** Notes the draft a claim made, or gives the claim back (`draftId` null) when the draft failed. */
export async function settleCampaign(store: Store, campaign: string, to: string, draftId: string | null) {
  const k = claimKey(campaign, to);
  const had = await store.get<Claim | null>(k);
  await store.put(k, draftId && had ? { ...had, draftId } : null);
}

/** Everyone a campaign has gone to, and every address flagged do-not-email. */
export async function campaignLedger(store: Store, campaign: string) {
  const prefix = claimKey(campaign, "");
  const claims: LedgerRow[] = [];
  for (const [k, v] of await store.list<Claim | null>({ prefix })) if (v) claims.push({ to: k.slice(prefix.length), ...v });
  const noEmail: string[] = [];
  for (const [k, v] of await store.list<unknown>({ prefix: NOMAIL })) if (v) noEmail.push(k.slice(NOMAIL.length));
  return { claims, noEmail };
}

/** Reads the do-not-email flag, or sets it when `on` is given. */
export async function noEmailFlag(store: Store, to: string, on?: boolean, at = new Date().toISOString()) {
  if (on !== undefined) await store.put(NOMAIL + to, on ? { at } : null);
  return { on: !!(await store.get(NOMAIL + to)) };
}
