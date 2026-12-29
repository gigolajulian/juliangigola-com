import type { HoursKV } from "../lib/booking/slots";
import { asRecord } from "../lib/json";
import {
  bookingByIntent,
  bookOwn,
  cancelOwn,
  dueHeadsUp,
  dueReminders,
  findBooking,
  holdOwn,
  releaseHold,
  liveHolds,
  markHeadsUp,
  markMissed,
  markReminded,
  readHours,
  rescheduleOwn,
  writeHours,
} from "../lib/booking/engine";
import { giftBookOwn, mintGift, readGift, restoreGift, voidGift } from "../lib/booking/gift";
import { addWait, claimWaits, dropWaits, forgetWaits, waitsFor } from "../lib/booking/waitlist";
import { type LockOps } from "../lib/lock/client";
import { takeQuota, type Store } from "../lib/lock/store";
import { readDraft } from "../lib/leads/mail/drafts";
import { sendDraft, sendRecord } from "../lib/leads/mail/send";
import { campaignLedger, claimCampaign, noEmailFlag, settleCampaign } from "../lib/leads/mail/ledger";
import { allTracks, noteBounce, noteDraft, noteHit, noteSent, readTrack } from "../lib/leads/mail/track";

/* ── the booking lock: one Durable Object for hello@'s calendar ─────
 * Every booking passes through `serial`, so a recheck and its insert
 * finish before the next booking's recheck starts. Its storage holds the
 * booking records (`lib/booking/engine.ts`). Reached by fetch, not RPC,
 * so it needs no runtime import and runs the same in the tests.
 * ─────────────────────────────────────────────────────────────── */

/** `op` names one of the lock's ops. */
const isOp = (ops: object, op: unknown): op is keyof LockOps => typeof op === "string" && Object.hasOwn(ops, op);

export class BookingLock {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private state: { storage: Store },
    private env: { GCAL_OAUTH?: string; INBOX?: HoursKV },
  ) {}

  /* An await inside a DO lets the next request in (fetch to Google opens
     the input gate), so the order is kept by hand. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  // Each op of `LockOps`, typed against the same map the caller (`lockOp`) is. Ids arrive as JSON, so String() them.
  private ops(store: Store): { [K in keyof LockOps]: (arg: LockOps[K][0]) => Promise<LockOps[K][1]> } {
    const env = this.env;
    return {
      book: (arg) => this.serial(() => bookOwn(store, env.GCAL_OAUTH, arg, env.INBOX)),
      cancel: (id) => this.serial(() => cancelOwn(store, env.GCAL_OAUTH, String(id))),
      reschedule: ({ id, start }) => this.serial(() => rescheduleOwn(store, env.GCAL_OAUTH, id, start, env.INBOX)),
      due: async () => ({ records: await dueReminders(store) }),
      reminded: async (id) => ({ ok: (await markReminded(store, String(id)), true) }),
      dueHeads: async () => ({ records: await dueHeadsUp(store) }),
      headed: async (id) => ({ ok: (await markHeadsUp(store, String(id)), true) }),
      missed: async ({ id, kind }) => ({ ok: (await markMissed(store, String(id), kind === "headed" ? "headed" : "reminded"), true) }),
      // Dates already past are dropped on read, so the desk's Hours never lists them.
      hours: async () => ({ hours: await readHours(store) }),
      // Checked by the route (`cleanHours`); queued so no booking reads half of it.
      setHours: (hours) => this.serial(async () => (await writeHours(store, hours), { hours })),
      take: ({ key, day, cap }) => this.serial(() => takeQuota(store, String(key), String(day), Number(cap))),
      get: async (id) => ({ record: (await findBooking(store, String(id))) ?? null }),
      byIntent: async (intent) => ({ record: await bookingByIntent(store, String(intent)) }),
      hold: ({ id, slug, start, take, extras }) =>
        this.serial(() =>
          holdOwn(
            store,
            env.GCAL_OAUTH,
            { id: String(id), slug: String(slug), start: String(start), take: take && String(take), extras: extras && String(extras) },
            env.INBOX,
          ),
        ),
      holds: async () => ({ held: Object.values(await liveHolds(store)) }),
      release: (a) =>
        this.serial(() => (typeof a === "string" ? releaseHold(store, a) : releaseHold(store, String(a.id), String(a.take)))),
      // The waitlist (`lib/booking/waitlist.ts`) is one key, so every write is queued.
      waitAdd: (a) =>
        this.serial(() => addWait(store, { email: String(a.email), slug: String(a.slug), month: a.month ? String(a.month) : undefined })),
      waitClaim: ({ send }) => this.serial(() => claimWaits(store, send === true)),
      waitDone: (keys) => this.serial(async () => (await dropWaits(store, keys.map(String)), { ok: true })),
      waitForget: (person) => this.serial(async () => ({ removed: await forgetWaits(store, String(person)) })),
      waitFor: async (email) => ({ entries: await waitsFor(store, String(email)) }),
      // Queued with the bookings: Gmail's send happens inside, so a second tap waits and reads the first one's record.
      sendDraft: ({ id, messageId, paper }) =>
        this.serial(() => sendDraft(store, env.GCAL_OAUTH, { id: String(id), messageId: messageId && String(messageId), paper: paper && String(paper) })),
      sendState: async (id) => ({ record: await sendRecord(store, String(id)) }),
      mailDraft: async (d) => (await noteDraft(store, d), { ok: true }),
      mailHit: async ({ track, hit }) => ({ kept: await noteHit(store, String(track), hit) }),
      // The thread fallback asks Gmail whether the noted draft is gone before it calls the draft sent.
      mailSent: async (m) => ({ track: await noteSent(store, m, async (id) => !(await readDraft(env.GCAL_OAUTH, id))) }),
      mailBounce: async (b) => ({ track: await noteBounce(store, b) }),
      mailRead: (track) => readTrack(store, String(track)),
      mailAll: async () => ({ records: await allTracks(store) }),
      // Queued, so two batches can't both read the person as free.
      campaignClaim: ({ campaign, to }) => this.serial(() => claimCampaign(store, String(campaign), String(to), new Date().toISOString())),
      campaignSettle: ({ campaign, to, draftId }) =>
        this.serial(async () => (await settleCampaign(store, String(campaign), String(to), draftId && String(draftId)), { ok: true })),
      campaignLedger: (campaign) => campaignLedger(store, String(campaign)),
      noEmail: ({ to, on }) => this.serial(() => noEmailFlag(store, String(to), typeof on === "boolean" ? on : undefined)),
      // Queued: one code is minted once per purchase and spent once, with its booking.
      giftMint: (input) => this.serial(() => mintGift(store, input)),
      giftRead: async (code) => ({ gift: await readGift(store, String(code)) }),
      giftBook: (arg) => this.serial(() => giftBookOwn(store, env.GCAL_OAUTH, arg, env.INBOX)),
      giftRestore: (arg) => this.serial(() => restoreGift(store, arg)),
      giftVoid: ({ intent }) => this.serial(() => voidGift(store, String(intent))),
    };
  }

  async fetch(request: Request): Promise<Response> {
    const { op, arg } = asRecord(await request.json());
    const ops = this.ops(this.state.storage);
    try {
      // The argument is not rechecked here: `lockOp` callers send it typed, and the routes check what a visitor sent.
      if (isOp(ops, op)) return Response.json(await (ops[op] as (a: unknown) => Promise<unknown>)(arg));
      return Response.json({ error: "unknown op" }, { status: 400 });
    } catch (e) {
      console.error("booking lock", op, String(e));
      return Response.json({ error: String(e) }, { status: 500 });
    }
  }
}
