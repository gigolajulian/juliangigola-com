import { afterBooked, cancelledSubject, sendCancelled, type CancelMoney } from "@/lib/booking/confirm";
import { enquiry, enquiryKey } from "@/lib/leads/enquiry";
import { putEnquiry } from "@/lib/leads/inbox-store";
import { sealerFor } from "@/lib/seal";
import { TZ, whenPT } from "@/lib/time-zone";
import { logMail, recordLead } from "@/lib/leads/lead-store";
import { EARLY_SHARE, EVENTS, refundCents, refundShare, type Booking } from "@/lib/booking/rules";
import { depositPaid, parseBooking, type BookingEnv, type BookingRecord } from "@/lib/booking/engine";
import { lockOp } from "@/lib/lock/client";
import { sendWaitlist } from "@/lib/booking/waitlist";
import { manageLinks } from "@/lib/booking/manage-link";
import { giftCodeOf, giftDate, isGiftIntent } from "@/lib/booking/gift";

/* ── the deposit ──────────────────────────────────────────────────
 * The paid sessions take a deposit on the
 * site, in the site's own card, before the time is booked. The order
 * is what keeps it honest: nothing is booked until Stripe says the money
 * arrived, so there are no unpaid holds.
 *
 *   1. POST /api/deposit checks the time is still open and creates a
 *      PaymentIntent. What to book rides on the intent's metadata, so an
 *      abandoned card costs no KV write.
 *   2. The visitor pays in the Stripe Payment Element.
 *   3. Stripe's signed webhook (`/api/stripe`) books the time through the
 *      lock (`lib/booking/engine.ts`). If the time went in the meantime,
 *      the deposit is refunded at once. If even the refund fails, the Inbox gets a row saying so.
 *   4. The card polls GET /api/deposit/<id> for the outcome. The webhook
 *      copies it onto the intent's metadata and the poll reads it from
 *      Stripe: KV caches a miss for up to a minute at the visitor's
 *      location, so the card read "pending" after the booking was made
 *      (QA).
 *   5. Julian hears about it: hello@ gets a mail for every
 *      deposit booked, refunded, or paid and stuck. The client's receipt
 *      is Stripe's, from `receipt_email`, and the site's own confirmation
 *      (`lib/booking/confirm.ts`) once the time is booked.
 *
 * Stripe is called over its REST API with fetch, no SDK: three calls do
 * not need a dependency. Test-mode keys until Julian says live.
 *
 * The deposit is half of the session and its extras
 * (`depositWith` in `lib/booking/extras.ts`). The charge is set here from
 * the slug and the extras it offers, never from the request. What a booking paid is read off the intent and kept
 * on its record, so a refund, a mail or a log never guesses.
 * ─────────────────────────────────────────────────────────────── */

import { type Attachment } from "@/lib/email/hello-mail";
import { alertAndLog } from "@/lib/leads/hello-log";
import { stripe } from "@/lib/stripe";
import { CURRENCY, DEPOSIT_KIND, DEPOSIT_SESSIONS, LEGACY_DEPOSIT, takesDeposit } from "@/lib/leads/deposit-terms";
import { logged } from "@/lib/utils";
import { miniOf } from "@/lib/booking/minis";
import { usdTrim } from "@/lib/leads/invoice";
import { depositWith, keptExtras, lostExtras, owedOn, plusTravel, totalOf } from "@/lib/booking/extras";
/** The charge in cents for a session and its extras. Throws on a slug that takes no deposit: `parseBooking` lets none through. */
export function amountOf(slug: string, extras?: string): number {
  if (!takesDeposit(slug)) throw new Error("Not a paid session.");
  return depositWith(slug, extras) * 100;
}
/** How old a webhook's timestamp may be before it is treated as a replay. */
const TOLERANCE_S = 300;
/** The wait before the lock is asked again after an error. */
export const RETRY_MS = 1000;
/** Each paid event's name, as its rule titles it. */
export const SESSION: { [slug: string]: string } = Object.fromEntries(DEPOSIT_SESSIONS.map((s) => [s, EVENTS[s].title]));
/** A mini's intent says "paid in full": there is no balance after it. */
const word = (slug: string) => (miniOf(slug) ? "paid in full" : "deposit");

/** The intent in Stripe's dashboard, test or live as the key is. */
export const dashboardLink = (intent: string, key: string) =>
  `https://dashboard.stripe.com/${/_live_/.test(key) ? "" : "test/"}payments/${intent}`;

/** What GET /api/deposit/<id> reports. "booking" is internal: a webhook is on it. */
export type Status = "pending" | "booking" | "booked" | "refunded" | "failed";
export type DepositRecord = { status: Status; at: string; booking?: { uid: string; start: string }; warned?: true };

/** How long "booking" may stand before Stripe's retry takes it as stuck. */
const STUCK_MS = 2 * 60 * 1000;

export const recordKey = (intent: string) => `deposit:${intent}`;
/** A reference sent with the deposit (`app/api/deposit/[id]`): `f<n>` a file, `picks` frames of mine. */
export const refKey = (intent: string, part: string) => `dref:${intent}:${part}`;
export const isIntentId = (s: string) => /^pi_[A-Za-z0-9]{8,64}$/.test(s);

/** The PaymentIntent's form, with the booking and its slot hold (`holdOwn`) in its metadata. */
export function intentForm(b: Booking, hold?: string, take?: string): { [k: string]: string } {
  const form: { [k: string]: string } = {
    amount: String(amountOf(b.slug, b.extras)),
    currency: CURRENCY,
    // Card only, to match the card's deferred-intent Elements. Apple Pay and
    // Google Pay ride on card.
    "payment_method_types[]": "card",
    receipt_email: b.email,
    // Who and which session, readable in Stripe's payments list. Stripe prints it on the client's receipt too.
    // "Session" is the shoot's time, "Booked" the day they paid, both Pacific.
    description: `${SESSION[b.slug] ?? EVENTS[b.slug]?.title ?? b.slug} ${word(b.slug)}: ${b.name}. Session ${whenPT(b.start)}. Booked ${new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" }).format(new Date())}.`,
  };
  for (const [k, v] of Object.entries(b)) if (v) form[`metadata[${k}]`] = v;
  // Marks the site's own intents: the webhook leaves every other payment
  // on the account (invoices, payment links) alone.
  form["metadata[kind]"] = DEPOSIT_KIND;
  // What the whole costs as they saw it: the booking keeps it if a price changes before the webhook.
  const total = totalOf(b.slug, b.extras);
  if (total != null) form["metadata[total]"] = String(total);
  if (hold) form["metadata[hold]"] = hold;
  if (take) form["metadata[take]"] = take;
  return form;
}

/** The booking back out of an intent's metadata. */
export const fromMetadata = (m: { [k: string]: string } | undefined) => parseBooking(m ?? {});

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Whether `Stripe-Signature` signs this body: `t=<unix>,v1=<hex>`, an
 * HMAC-SHA256 of `${t}.${body}` keyed with the endpoint's `whsec_` secret.
 * Old timestamps are refused so a captured request cannot be replayed.
 */
export async function verifyStripe(body: string, header: string, secret: string, now = Date.now()): Promise<boolean> {
  const parts = header.split(",").map((p) => p.split("="));
  const t = parts.find(([k]) => k === "t")?.[1] ?? "";
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!/^\d+$/.test(t) || !sigs.length || Math.abs(now / 1000 - +t) > TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  // Same length hex strings, compared without stopping at the first difference.
  return sigs.some((s) => s.length === want.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) === 0);
}

/** The webhook's env: the booking flow's, with the inbox and the Stripe key it cannot run without. */
type Env = BookingEnv & { INBOX: NonNullable<CloudflareEnv["INBOX"]>; STRIPE_SECRET_KEY: string; GCAL_OAUTH?: string };

/** "Visa ending 4242", from the charge; nothing if Stripe will not say. */
async function cardOf(key: string, intent: string) {
  try {
    const pi = (await stripe(key, `/payment_intents/${intent}?expand[]=latest_charge`)) as {
      latest_charge?: { payment_method_details?: { card?: { brand?: string; last4?: string } } };
    };
    const c = pi.latest_charge?.payment_method_details?.card;
    return c?.last4 ? `${c.brand ? c.brand[0].toUpperCase() + c.brand.slice(1) : "Card"} ending ${c.last4}` : undefined;
  } catch {
    return undefined;
  }
}

const SAID = { booked: "Deposit paid", refunded: "Deposit refunded", failed: "Deposit paid, not booked, not refunded" } as const;
const NEXT = {
  booked: "Booked.",
  refunded: "The time was gone, so Stripe refunded them. Nothing is booked.",
  failed: "The time could not be booked and the automatic refund failed. Refund it by hand in Stripe and email them.",
};

/** The references sent with a deposit (`app/api/deposit/[id]`): files to attach, and the frames of mine they picked. Nothing if KV fails. */
async function refsOf(inbox: Env["INBOX"], intent: string): Promise<{ files: Attachment[]; picks: string[] }> {
  try {
    type Key = { name: string; metadata?: { name: string; type: string } };
    const { keys } = (await inbox.list({ prefix: refKey(intent, "") })) as { keys: Key[] };
    const files: (Attachment | null)[] = await Promise.all(
      keys
        .filter((k: Key) => k.metadata?.type)
        .map(async (k: Key) => {
          const buf = (await inbox.get(k.name, "arrayBuffer")) as ArrayBuffer | null;
          const m = k.metadata;
          return buf && m ? { content: buf, filename: m.name, type: m.type, disposition: "attachment" as const } : null;
        }),
    );
    const picks = (((await inbox.get(refKey(intent, "picks"))) as string | null) ?? "").split("\n").filter(Boolean);
    return { files: files.filter((f): f is Attachment => f !== null), picks };
  } catch (e) {
    console.error("deposit refs", String(e));
    return { files: [], picks: [] };
  }
}

/** "Portraits, <when>, <name>, $100": the tail of a deposit mail's subject. */
const whatOf = (who: Booking | undefined, usd: number) =>
  who ? [SESSION[who.slug] ?? who.slug, whenPT(who.start), who.name, `$${usd}`].join(", ") : `$${usd}`;

/** A deposit paid and left unsettled: a line on the client's lead, flagged so the desk shows it. */
const flagStuck = async (env: Env, who: Booking | undefined, intent: string, note: string) => {
  if (who)
    await recordLead(env, who.email, {
      event: { at: new Date().toISOString(), kind: "deposit-stuck", ref: intent, note },
      name: who.name,
      kind: who.slug,
      flag: "stuck",
    });
};

/** A plain mail to hello@ saying how a deposit ended. A failed send is logged, never a failed webhook. */
async function tell(env: Env, status: keyof typeof SAID, b: Booking | string, link: string, intent: string, usd: number, broke = "", made?: BookingRecord) {
  const who = typeof b === "string" ? undefined : b;
  const what = whatOf(who, usd);
  const refs = await refsOf(env.INBOX, intent);
  // A refund after an error is not a taken time: say what broke.
  const next =
    broke && status === "refunded"
      ? `The booking failed on an error (${broke}), so Stripe refunded them. Check Calendar for an event the error may have left.`
      : broke && status === "failed"
        ? `${NEXT.failed} The error: ${broke}`
        : NEXT[status];
  const { added, due } = made ? owedOn(made) : {};
  const lines = [
    who ? `${who.name} <${who.email}>` : "Unknown client",
    next,
    ...(added ? [`Extras: ${added.join(", ")}`] : []),
    ...(made ? lostExtras(made.slug, who?.extras, keptExtras(made)) : []),
    ...(due ? [`Due after the shoot: $${due}${plusTravel(made?.where)}.`] : []),
    `Stripe: ${link}`,
  ];
  if (refs.files.length) lines.push("", `References attached: ${refs.files.length}`);
  if (refs.picks.length) lines.push("", "Picked from my work:", ...refs.picks.map((src) => `https://juliangigola.com${src}`));
  const subject = `${SAID[status]}: ${what}`;
  await alertAndLog(env, subject, lines, { who, log: { kind: `deposit-${status}`, booking: intent }, attachments: refs.files });
  // The money itself, on the activity log: what was paid in, and out again on a refund.
  // One write for both lines: KV takes one write a second to a key.
  const at = new Date().toISOString();
  if (who)
    await recordLead(env, who.email, [
      { event: { at, kind: "payment" as const, ref: intent, note: "Deposit", amount: usd } },
      ...(status === "refunded"
        ? [{ event: { at, kind: "refund" as const, ref: `refund-${intent}`, note: "Deposit, the time was gone", amount: usd } }]
        : []),
    ]);
}

/**
 * A paid intent becomes a booking, once. Stripe may deliver the same event
 * twice; the record makes every delivery after the first a no-op.
 * ponytail: KV is not a lock, so two deliveries in the same second could both
 * book. Stripe spaces its retries by minutes; a Durable Object if that changes.
 */
export async function bookDeposit(
  env: Env,
  intent: string,
  metadata: { [k: string]: string } | undefined,
  cents?: number,
  /** When the intent was made (Stripe's `created`, ms): the notice is counted from the card, not from the webhook. */
  created?: number,
  wait?: (p: Promise<unknown>) => void,
): Promise<Status> {
  const parsed = fromMetadata(metadata);
  // What the intent took, from Stripe; unset, the session's own deposit.
  const usd = cents !== undefined ? cents / 100 : parsed.ok ? depositWith(parsed.booking.slug, parsed.booking.extras) : LEGACY_DEPOSIT;
  const key = recordKey(intent);
  const link = dashboardLink(intent, env.STRIPE_SECRET_KEY);
  // Mails and lead lines, once the status is saved: after Stripe has its answer when the route can wait, else now.
  const after = async (p: Promise<unknown>) => {
    if (wait) wait(p.catch(logged("deposit after", intent)));
    else await p;
  };

  const put = async (r: Omit<DepositRecord, "at">) => {
    const write = env.INBOX.put(key, JSON.stringify({ ...r, at: new Date().toISOString() }), { expirationTtl: 90 * 864e2 });
    // "booking" must land, or a retry books twice. The outcome is only a
    // record, and KV refuses a second write to a key within a second: a
    // failed one must never turn a booking into a refund.
    if (r.status === "booking") return write;
    await write.catch(logged("deposit record", r.status));
    // The card's copy (see 4. above). A failed copy only leaves the card on
    // "Still confirming"; it must never turn a booking into a refund.
    const form: { [k: string]: string } = { "metadata[outcome]": r.status };
    if (r.booking) Object.assign(form, { "metadata[cal_uid]": r.booking.uid, "metadata[cal_start]": r.booking.start });
    await stripe(env.STRIPE_SECRET_KEY, `/payment_intents/${intent}`, form).catch(logged("deposit metadata", r.status));
  };

  // A booked time: the status first, then hello@'s mail and the client's confirmation.
  const booked = async (want: Booking, booking: BookingRecord): Promise<Status> => {
    await put({ status: "booked", booking: { uid: booking.id, start: booking.start } });
    await after(
      (async () => {
        await tell(env, "booked", want, link, intent, usd, "", booking);
        // Not `confirmOf`: this mail maps the paid Booking and adds the card Stripe charged. The fee comes from the record, so it says 90% back.
        await afterBooked(
          env,
          booking,
          async () => ({
            ...want,
            ...owedOn(booking),
            session: SESSION[want.slug] ?? EVENTS[want.slug]?.title ?? want.slug,
            ...(miniOf(want.slug) ? { full: true } : {}),
            start: booking.start,
            end: booking.end,
            uid: booking.id,
            deposit: {
              ref: intent,
              at: new Date().toISOString(),
              amount: usd,
              card: await cardOf(env.STRIPE_SECRET_KEY, intent),
              fee: booking.fee,
            },
            manage: await manageLinks(env.BOOKING_SECRET, booking),
          }),
          { deposit: link, email: want.email },
        );
      })(),
    );
    return "booked";
  };

  const seen = await env.INBOX.get(key);
  if (seen) {
    const r = JSON.parse(seen) as DepositRecord;
    /* "booking" is written before the lock is asked. If the Worker was cut
       off there, every retry from Stripe returned here in silence and the
       deposit sat paid, maybe booked, maybe not. Past two minutes, hello@
       hears once; the record keeps its status and is marked warned. */
    // Under two minutes and not yet warned: "booking", so the webhook asks
    // Stripe to come back (503). Once hello@ has heard, Stripe may stop.
    if (r.status === "booking" && r.warned) return "failed";
    if (r.status === "booking" && Date.now() - Date.parse(r.at) > STUCK_MS) {
      // Cut off after the lock booked: the time is held, so finish it as booked instead of warning (audit 8853ae1).
      const had = parsed.ok ? await lockOp(env, "byIntent", intent).catch(logged("deposit byIntent", intent)) : undefined;
      if (parsed.ok && had?.record) return booked(parsed.booking, had.record);
      const who = parsed.ok ? parsed.booking : undefined;
      const what = whatOf(who, usd);
      await env.INBOX.put(key, JSON.stringify({ ...r, warned: true }), { expirationTtl: 90 * 864e2 }).catch(
        logged("deposit record", "warned"),
      );
      await flagStuck(env, who, intent, what);
      const subject = `Deposit stuck: check Stripe and the calendar: ${what}`;
      await alertAndLog(
        env,
        subject,
        [
          who ? `${who.name} <${who.email}>` : "Unknown client",
          `Paid, and the booking was started at ${r.at} but never finished. Check the calendar for the booking, then book or refund in Stripe by hand.`,
          `Stripe: ${dashboardLink(intent, env.STRIPE_SECRET_KEY)}`,
        ],
        { who, log: { kind: "deposit-stuck", booking: intent } },
      );
      return "failed";
    }
    return r.status;
  }

  await put({ status: "booking" });

  let broke = "";
  // What tell() and the stuck row read: the booking, or why the metadata is not one.
  const b = parsed.ok ? parsed.booking : parsed.reason;
  if (parsed.ok) {
    const want = parsed.booking;
    // The site's engine rechecks and books in one step, inside its lock.
    // Only the booking itself may end in a refund: a step after it never undoes a booked time.
    // An error can come after the lock booked (its answer lost on the way back), so it is asked once more before
    // any refund: a book by intent returns the booking it already made (`bookOwn`) instead of booking twice.
    // `hold`: the time this intent held while the card was paid (`holdOwn`), open to this booking only.
    const hold = metadata?.hold;
    const total = Number(metadata?.total);
    const book = () =>
      lockOp(env, "book", { ...want, intent, deposit: usd, ...(total > 0 ? { total } : {}), ...(created ? { at: created } : {}), ...(hold ? { hold } : {}) });
    const own = await book()
      .catch(async (e: unknown) => {
        console.error("deposit book", String(e));
        await new Promise((go) => setTimeout(go, RETRY_MS));
        return book();
      })
      .catch((e: unknown) => {
        broke = String(e);
        console.error("deposit book again", broke);
        return null;
      });
    if (own?.ok) return booked(want, own.record);
  }

  try {
    await stripe(env.STRIPE_SECRET_KEY, "/refunds", { payment_intent: intent }, `refund-${intent}`);
    await put({ status: "refunded" });
    await after(tell(env, "refunded", b, link, intent, usd, broke));
    return "refunded";
  } catch (e) {
    const why = String(e);
    console.error("deposit refund", why);
    await put({ status: "failed" });
    const now = Date.now();
    const id = crypto.randomUUID();
    const who = typeof b === "string" ? { name: "Unknown", email: "" } : b;
    const row = {
      ...enquiry(
        {
          type: "other",
          name: who.name,
          email: who.email,
          detail: `Deposit paid, not booked, not refunded`,
          message: `A $${usd} deposit (${intent}) was paid, but the time could not be booked and the automatic refund failed (${why}). Refund it by hand in Stripe and email them.`,
        },
        now,
        id,
      ),
      type: "booking",
    };
    // Sealed (lib/leads/inbox-store.ts), never plain. A row that cannot be written must not stop the flag and the
    // mail below: they are how the stuck deposit gets seen.
    try {
      const seal = await sealerFor(env);
      if (!seal) throw new Error("LEADS_KEY unset or malformed");
      await putEnquiry(env.INBOX, seal, enquiryKey(now, id.slice(0, 8)), row);
    } catch (e) {
      console.error("deposit failed row not stored", String(e));
    }
    await flagStuck(env, typeof b === "string" ? undefined : b, intent, row.detail);
    await after(tell(env, "failed", b, link, intent, usd, why));
    return "failed";
  }
}

/** After a cancel has taken a booking off the calendar: the refund through Stripe when there is a deposit and a
    key, a cancel line on the lead, a refund line if it went, a mail to hello@, the client's note and its log.
    `by`: the client cancels under the refund rule, read against the time it was booked for at the moment of the
    cancel (`refundShare`); Julian cancels from the desk with the whole deposit back whatever the hour, and his two
    lead lines share one time. Whether it refunded, and the dollars that went back (0 when none did). */
export async function cancelBooking(
  env: BookingEnv,
  r: BookingRecord,
  was: BookingRecord,
  by: "client" | "julian",
): Promise<{ refunded: boolean | undefined; back: number; restored: { code: string; cents: number } | null }> {
  // A booking paid by a gift code has no card: nothing goes to Stripe, its code is restored instead (`cancelGiftBooking`).
  if (isGiftIntent(r.intent)) return cancelGiftBooking(env, r, was, by);
  const card = r.intent;
  const o = (by === "julian" ? deskCancel : clientCancel)(r, was);
  const who = { name: r.name, email: r.email };
  const key = env.STRIPE_SECRET_KEY;
  const refund = card && key && o.refund ? { ...o.refund, key } : undefined;
  // A refund owed with no key to send it is a failed refund (by hand), never "kept".
  let refunded: boolean | undefined = card && o.refund && !key ? false : undefined;
  if (refund)
    refunded = await stripe(refund.key, "/refunds", refund.form, refund.ref).then(
      () => true,
      () => false,
    );
  const at = o.oneStamp ? new Date().toISOString() : undefined;
  await recordLead(env, r.email, { event: { at: at ?? new Date().toISOString(), kind: "cancel", ref: `cancel:${r.id}`, note: o.note } });
  // What went back, off this booking's record, so the log says what Stripe did.
  if (refunded && refund)
    await recordLead(env, r.email, {
      event: { at: at ?? new Date().toISOString(), kind: "refund", ref: refund.ref, note: o.refundNote, amount: o.back },
    });
  await alertAndLog(
    env,
    o.subject,
    [
      `${r.name} <${r.email}>`,
      o.line,
      o.money(refunded),
      ...(card && key ? [`Stripe: ${dashboardLink(card, key)}`] : []),
    ],
    { who, log: { kind: "cancelled", booking: r.id } },
  );
  const gone = { ...who, session: r.session, start: was.start, end: was.end, ...(miniOf(r.slug) ? { full: true } : {}) };
  if (await sendCancelled(env.CLIENT_EMAIL, gone, { refund: o.mail(refunded), usd: o.usd, back: o.back }))
    await logMail(env, r.email, cancelledSubject(gone), { to: "client", kind: "cancelled", booking: r.id });
  // The freed time is ready for anyone waiting on it (never throws; the hourly run retries what fails).
  await sendWaitlist(env);
  return { refunded, back: refunded ? o.back : 0, restored: null };
}

/** A cancel of a booking paid by a gift code: no Stripe and no refund. Cancelled 24 hours or more before (`refundShare`),
    or by Julian from the desk, the code comes back through the lock (`restoreGift`; `restoredCents` says how much);
    under 24 hours it stays used. hello@, the lead and the client are told what became of the code. */
async function cancelGiftBooking(env: BookingEnv, r: BookingRecord, was: BookingRecord, by: "client" | "julian") {
  const code = giftCodeOf(r.intent) ?? "";
  // The share a card booking made now would get: a gift booking carries the same `fee` stamp (`bookOwn`).
  const share = by === "julian" ? 1 : refundShare(was);
  const out = share
    ? await lockOp(env, "giftRestore", { code, booking: r.id, share }).catch((e: unknown) => {
        console.error("gift restore", String(e));
        return null;
      })
    : null;
  const got = out?.restored ?? null;
  const state = !share ? "kept" : out?.voided ? "void" : !got ? "late" : got.expired ? "expired" : "restored";
  const usd = (got?.cents ?? 0) / 100;
  const until = got ? giftDate(got.expires) : "";
  const said = {
    restored: `Gift code restored ($${usd})`,
    expired: `Gift code restored, expired on ${until}`,
    kept: "Gift code kept (under 24 hours)",
    void: "Gift code void (its purchase was refunded)",
    late: "Gift code NOT restored",
  }[state];
  const note = [r.session, whenPT(was.start), ...(by === "julian" ? ["by Julian"] : [])].join(", ");
  const who = { name: r.name, email: r.email };
  await recordLead(env, r.email, { event: { at: new Date().toISOString(), kind: "cancel", ref: `cancel:${r.id}`, note: `${note} | ${said}` } });
  const money = {
    restored: `The code is restored in full ($${usd}) and works again.`,
    expired: `The code is restored, but it expired on ${until}.`,
    kept: "Under 24 hours: the code stays used.",
    void: "The gift purchase was refunded, so the code is void and was not restored.",
    late: `Restoring it FAILED: restore ${code} by hand.`,
  }[state];
  await alertAndLog(
    env,
    by === "julian" ? `Cancelled by you: ${cancelled(r, was)}` : `Cancelled: ${cancelled(r, was)}`,
    [
      `${r.name} <${r.email}>`,
      by === "julian"
        ? "Cancelled from the lead desk. The event is off the calendar and the client is told."
        : "Cancelled by the client. The event is off the calendar.",
      `Paid with gift code ${code}: nothing went back to a card. ${money}`,
    ],
    { who, log: { kind: "cancelled", booking: r.id } },
  );
  const gone = { ...who, session: r.session, start: was.start, end: was.end };
  const gift = { code, state, cents: got?.cents ?? 0, expires: got?.expires ?? "", mine: by === "julian", sessionType: got?.sessionType } as const;
  if (await sendCancelled(env.CLIENT_EMAIL, gone, { refund: "gift", usd: 0, back: 0, gift }))
    await logMail(env, r.email, cancelledSubject(gone), { to: "client", kind: "cancelled", booking: r.id });
  await sendWaitlist(env);
  return { refunded: undefined, back: 0, restored: got ? { code, cents: got.cents } : null };
}

/** What a cancel refunds and says: the lead lines, hello@'s mail and the client's. */
type CancelTerms = {
  refund?: { form: { [k: string]: string }; ref: string };
  note: string;
  refundNote: string;
  /** The two lead lines share one time. */
  oneStamp: boolean;
  subject: string;
  line: string;
  money: (refunded: boolean | undefined) => string;
  mail: (refunded: boolean | undefined) => CancelMoney["refund"];
  /** The deposit in dollars, 0 when none. */
  usd: number;
  /** Dollars going back: the refund log line and the client's mail. */
  back: number;
};

const cancelled = (r: BookingRecord, was: BookingRecord) => [r.session, whenPT(was.start), r.name].join(", ");

/** The client's cancel. A whole refund is sent as before, with no amount; a part one names its cents and shares
    the ref Stripe's webhook logs it under (`refund-<intent>-<cents so far>`), so the log never counts it twice. */
function clientCancel(r: BookingRecord, was: BookingRecord): CancelTerms {
  // A mini (paid in full) runs on its own rule: all of it 7 days or more ahead, none after.
  const full = !!miniOf(r.slug);
  const share = r.intent ? refundShare({ ...was, full }) : 0;
  const paid = depositPaid(r) ?? 0;
  const cents = refundCents(paid, share);
  const back = cents / 100;
  const pct = Math.round(share * 100);
  const ref = share === 1 ? `refund-${r.intent}` : `refund-${r.intent}-${cents}`;
  return {
    refund: share ? { form: { payment_intent: r.intent ?? "", ...(share === 1 ? {} : { amount: String(cents) }) }, ref } : undefined,
    note: [r.session, whenPT(was.start)].join(", "),
    refundNote: full
      ? "Payment, cancelled 7 days or more ahead"
      : share === 1
        ? "Deposit, cancelled 48 hours or more ahead"
        : `${pct}% of the deposit, cancelled ${share === EARLY_SHARE ? "48 hours or more" : "24 to 48 hours"} ahead`,
    oneStamp: false,
    subject: `Cancelled: ${cancelled(r, was)}`,
    line: "Cancelled by the client. The event is off the calendar.",
    money: (refunded) =>
      !r.intent
        ? "No deposit."
        : refunded
          ? share === 1
            ? `Deposit refunded: ${usdTrim(back)}.`
            : `Refunded ${usdTrim(back)} of the $${paid} deposit (${pct}%). ${usdTrim(paid - back)} kept.`
          : refunded === false
            ? `The refund FAILED: refund ${usdTrim(back)} by hand in Stripe.`
            : full
              ? "Under 7 days: the payment is kept."
              : "Under 24 hours: the deposit is kept.",
    mail: (refunded) =>
      !r.intent
        ? "none"
        : refunded
          ? share === 1
            ? "refunded"
            : share === EARLY_SHARE
              ? "early"
              : "part"
          : refunded === false
            ? "late"
            : "kept",
    usd: paid,
    back,
  };
}

/** Julian's cancel from the desk: the whole charge, with no amount, under the ref Stripe's webhook logs a full
    refund by. */
function deskCancel(r: BookingRecord, was: BookingRecord): CancelTerms {
  const paid = depositPaid(r) ?? 0;
  return {
    refund: { form: { payment_intent: r.intent ?? "" }, ref: `refund-${r.intent}` },
    note: [r.session, whenPT(was.start), "by Julian"].join(", "),
    refundNote: "Deposit, cancelled by Julian",
    oneStamp: true,
    subject: `Cancelled by you: ${cancelled(r, was)}`,
    line: "Cancelled from the lead desk. The event is off the calendar and the client is told.",
    money: (refunded) =>
      !r.intent
        ? "No deposit."
        : refunded
          ? `Deposit refunded in full: $${paid}.`
          : `The refund FAILED: refund $${paid} by hand in Stripe.`,
    mail: (refunded) => (!r.intent ? "mineFree" : refunded ? "mine" : "late"),
    usd: paid,
    back: paid,
  };
}
