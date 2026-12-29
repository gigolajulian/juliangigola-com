import type { BookInput, BookingRecord, BookResult, ChangeResult, Hold, HoldResult } from "@/lib/booking/engine";
import type { Hours } from "@/lib/booking/rules";
import type { Gift, GiftBook, GiftBookResult, GiftRestore, GiftRestored, MintInput } from "@/lib/booking/gift";
import type { SendRecord, SendResult } from "@/lib/leads/mail/send";
import type { SentMail, TrackHit, TrackRecord } from "@/lib/leads/mail/track";
import type { Claim, LedgerRow } from "@/lib/leads/mail/ledger";
import type { WaitEntry } from "@/lib/booking/waitlist";
import { HttpError } from "@/lib/http";
import { outbound } from "@/lib/net";

export type LockEnv = {
  BOOKING_LOCK?: { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string, init: RequestInit): Promise<Response> } };
};

/** Each op the lock answers (`worker/booking-lock.ts`): [argument, answer]. */
export type LockOps = {
  book: [BookInput, BookResult];
  cancel: [string, ChangeResult];
  reschedule: [{ id: string; start: string }, ChangeResult];
  due: [null, { records: BookingRecord[] }];
  reminded: [string, { ok: true }];
  dueHeads: [null, { records: BookingRecord[] }];
  headed: [string, { ok: true }];
  /** A reminder or heads-up send failed: kept due for one retry (`markMissed`). */
  missed: [{ id: string; kind: "reminded" | "headed" }, { ok: true }];
  hours: [null, { hours: Hours }];
  setHours: [Hours, { hours: Hours }];
  /** One more against a daily quota (`key`, `day`), if it is under `cap`: race-safe, the lock runs one op at a time. */
  take: [{ key: string; day: string; cap: number }, { ok: boolean; count: number }];
  get: [string, { record: BookingRecord | null }];
  /** The booking a deposit's intent made, read only: a stuck webhook asks it before warning hello@. */
  byIntent: [string, { record: BookingRecord | null }];
  /** Holds a paid time while its client pays (`holdOwn`): queued with the bookings, so two can never hold one time. */
  hold: [{ id: string; slug: string; start: string; take?: string; extras?: string }, HoldResult];
  /** The live holds, read only: the picker shows their times as taken. */
  holds: [null, { held: Hold[] }];
  /** Ends a hold before it lapses (`releaseHold`): its payment failed, or its card was left unpaid. */
  /** A bare id: the card itself, left unpaid. `{ id, take }`: a failed payment, that taking only. */
  release: [string | { id: string; take: string }, { released: boolean }];
  /** "Tell me when a date opens" (`lib/booking/waitlist.ts`): leave an address, claim the ready entries to mail, drop the mailed, take a person off, read what is held about an address. */
  waitAdd: [{ email: string; slug: string; month?: string }, { ok: boolean }];
  waitClaim: [{ send: boolean }, { entries: WaitEntry[] }];
  waitDone: [string[], { ok: true }];
  waitForget: [string, { removed: number }];
  waitFor: [string, { entries: { slug: string; month?: string; askedAt: string; lapsesAt: string }[] }];
  /** Sends a Gmail draft once (`lib/leads/mail/send.ts`): the lock runs one at a time, so a repeat reads the first one's record. */
  sendDraft: [{ id: string; messageId?: string; paper?: string }, SendResult];
  /** A draft's send record, read only: the desk refuses to change or discard a draft that is sending or sent. */
  sendState: [string, { record: SendRecord | null }];
  /** Email tracking (`lib/leads/mail/track.ts`), none of it queued: each is a few storage calls with no fetch between. */
  mailDraft: [{ track: string; to: string; draftId: string; threadId?: string; subject?: string }, { ok: true }];
  mailHit: [{ track: string; hit: TrackHit }, { kept: boolean }];
  mailSent: [SentMail, { track: string | null }];
  mailBounce: [{ refs: string[]; at: string; reason: string }, { track: string | null }];
  mailRead: [string, { record: TrackRecord | null; hits: TrackHit[] }];
  mailAll: [null, { records: TrackRecord[] }];
  /** Campaign sent-once ledger and do-not-email (`lib/leads/mail/ledger.ts`); addresses canonical. */
  campaignClaim: [{ campaign: string; to: string }, { ok: boolean; claim: Claim }];
  campaignSettle: [{ campaign: string; to: string; draftId: string | null }, { ok: true }];
  campaignLedger: [string, { claims: LedgerRow[]; noEmail: string[] }];
  noEmail: [{ to: string; on?: boolean }, { on: boolean }];
  /** Gift codes (`lib/booking/gift.ts`): one code per purchase, read, and spent on a booking in one queued step. */
  giftMint: [MintInput, { gift: Gift; fresh: boolean }];
  giftRead: [string, { gift: Gift | null }];
  giftBook: [GiftBook, GiftBookResult];
  /** A gift-paid booking was cancelled: its code comes back (`restoreGift`), once. */
  giftRestore: [GiftRestore, GiftRestored];
  /** A gift's purchase was refunded: its code is void (`voidGift`), once. */
  giftVoid: [{ intent: string }, { gift: Gift | null; fresh: boolean }];
};

/** The longest a lock call may take: a booking inserts a Calendar event inside it. */
const LOCK_MS = 25_000;

/** One call to the one lock (`worker/booking-lock.ts`). Throws when it is missing or fails. */
export async function lockOp<K extends keyof LockOps>(env: LockEnv, op: K, arg: LockOps[K][0]): Promise<LockOps[K][1]> {
  const ns = env.BOOKING_LOCK;
  if (!ns) throw new Error("BOOKING_LOCK is not bound");
  const stub = ns.get(ns.idFromName("hello@"));
  // A timeout throws like any lock error: deposit's ask-again path (#1512) handles a lost answer, so no retry here.
  const res = await outbound("https://lock/", { method: "POST", body: JSON.stringify({ op, arg }), timeoutMs: LOCK_MS }, (u, i) =>
    stub.fetch(String(u), i),
  );
  if (!res.ok) {
    // A failing lock may answer plain text: keep the status when the body is not JSON.
    const out = (await res.json().catch(() => ({}))) as { error?: string };
    throw new HttpError(`booking lock ${op}: ${out.error ?? res.status}`, res.status);
  }
  return (await res.json()) as LockOps[K][1];
}
