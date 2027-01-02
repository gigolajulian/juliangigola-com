import { duration, EARLY_SHARE, MINI_MOVES, MINI_POLICY, PART_SHARE, REFUND_HOURS, refundShare } from "@/lib/booking/rules";
import { pacificFormat, whenPT } from "@/lib/time-zone";
import { LEGACY_DEPOSIT } from "@/lib/leads/deposit-terms";
import { usdTrim } from "@/lib/leads/invoice";
import { miniOf } from "@/lib/booking/minis";
import { atStudio, DIGITALS_GETS, owedOn, pairOf, plusTravel, promises } from "@/lib/booking/extras";
import { depositPaid, recordBooking, type BookingEnv, type BookingRecord, type CallVia } from "@/lib/booking/engine";
import { logMail, recordLead } from "@/lib/leads/lead-store";
import { manageLinks } from "@/lib/booking/manage-link";
import { alertAndLog } from "@/lib/leads/hello-log";
import { giftCodeOf, giftDate, giftWhat } from "@/lib/booking/gift";
import { EXTRA_PHOTO, morePhotos } from "@/lib/proofs/extra-photo";
import { termsFor } from "@/lib/proofs/terms";
import { sealerFor } from "@/lib/seal";
import { SIG_DARK, SIG_HTML, SIG_TEXT } from "@/lib/email/email-signature";
/* ── the client's confirmation email ──────────────────────────────
 * Every booking gets a branded "You’re in." mail from
 * the site.
 *
 *   - Paid sessions: sent by `bookDeposit` once the lock takes the booking, with
 *     the deposit's receipt block.
 *   - Free calls: sent by `/api/book`.
 *
 * Sent through `CLIENT_EMAIL`, the one binding that may mail outside
 * hello@, and only from book@ (`lib/email/client-mail.ts`). A failed send is logged, never a
 * failed booking. Look: the mock Julian approved (dark, IBM Plex Mono,
 * one accent, hairlines), table layout because mail clients need it.
 * Light by default, dark where the mail app supports
 * it (prefers-color-scheme). Gmail ignores the query and stays light.
 * ─────────────────────────────────────────────────────────────── */

import { CLIENT_FROM, clientReplyTo } from "@/lib/email/client-mail";

const FROM = CLIENT_FROM;
const REPLY_TO = clientReplyTo();
const SITE = "https://juliangigola.com";

export type Confirm = {
  name: string;
  email: string;
  /** "Portraits", "Wedding call". */
  session: string;
  /** Free calls read differently from shoots. */
  call?: boolean;
  /** How a free call is held. */
  via?: CallVia;
  start: string;
  end?: string;
  where?: string;
  /** The booking's id, shown short in the mail. */
  uid: string;
  /** `amount`: dollars paid; unset on a booking from before 2026-11-15, $100 then. */
  deposit?: {
    ref: string;
    at: string;
    amount?: number;
    card?: string;
    /** Paid by this gift code: no card, and a cancel restores the code instead of refunding. */
    gift?: string;
    /** A gift paid the whole session, not only the deposit: nothing is due on the day. */
    paidInFull?: true;
    /** The booking fee percent on its record; unset: a full refund when early. */ fee?: number;
  };
  /** The extras picked, in words, and the dollars left after the deposit (`owedOn`). */
  added?: string[];
  due?: number;
  /** What the session includes and what a photo more costs (`photosLine`). */
  photos?: string;
  /** A mini (`lib/booking/minis.ts`): paid in full, so no balance is due after it. */
  full?: boolean;
  /** The site's own reschedule and cancel links; null: none (no BOOKING_SECRET). */
  manage: { reschedule: string; cancel: string } | null;
  /** The time first booked, when it was moved since: the refund is judged by it. */
  firstStart?: string;
  /** Times the client has moved it: a mini moves once. */
  moves?: number;
  /** "reminder": the day-before mail from the lock Worker's cron. "headsup": three days ahead, while the early refund is open. */
  kind?: "reminder" | "headsup";
};

/** A stored booking as its confirm mail: the reschedule, the reminder and the heads-up. */
export const confirmOf = (r: BookingRecord, manage: Awaited<ReturnType<typeof manageLinks>>) => ({
  name: r.name,
  email: r.email,
  session: r.session,
  call: r.call,
  via: r.via,
  start: r.start,
  end: r.end,
  where: r.where,
  uid: r.id,
  ...owedOn({ ...r, deposit: depositPaid(r) }),
  manage,
  firstStart: r.firstStart,
  moves: r.moves,
  ...(miniOf(r.slug) ? { full: true } : {}),
  ...(r.intent
    ? { deposit: { ref: r.intent, at: r.at, amount: depositPaid(r), fee: r.fee, ...(giftCodeOf(r.intent) ? { gift: giftCodeOf(r.intent) } : {}), ...(r.paidInFull ? { paidInFull: true as const } : {}) } }
    : {}),
});

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "Wed, Oct 21, 4:00 to 5:00 PM PDT", Julian's time with no city. */
export function timeRange(start: string, end?: string) {
  const s = new Date(start);
  const day = pacificFormat({ weekday: "short", month: "short", day: "numeric" }).format(s);
  const time = pacificFormat({ hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const e = end ? new Date(end) : null;
  /* ICU folds 1:00 AM PDT to 1:00 AM PST (the night clocks fall back) into
     one "1:00 AM PDT", so a range with no dash is written out both ends. */
  const r = e && +e > +s ? time.formatRange(s, e) : "";
  const range = !e || !r ? time.format(s) : /[–-]/.test(r) ? r.replace(/\s*[–-]\s*/, " to ") : `${time.format(s)} to ${time.format(e)}`;
  return `${day}, ${range}`.replace(/ | /g, " ");
}

const first = (name: string) => name.trim().split(/\s+/)[0] || "there";

// "Portraits" reads "your portrait session", not "your portraits session".
const SINGULAR: Record<string, string> = { portraits: "portrait", headshots: "headshot", weddings: "wedding" };
function sessionWord(name: string): string {
  const s = name.toLowerCase().replace(/ photos$/, "");
  return SINGULAR[s] ?? s;
}

/** "The balance, $350, is due after the shoot." Travel is worked out by hand, so away from the studio it says so. */
const balanceLine = (c: Confirm) => `The balance${c.due ? `, $${c.due}${plusTravel(c.where)},` : ""} is due after the shoot`;
/** Whether nothing is left to pay: a mini, or a full gift with no extras on top. */
const settled = (c: Confirm) => !!c.full || (!!c.deposit?.paidInFull && !c.due);
const paidHead = (c: Confirm) => (settled(c) ? "Paid in full" : c.deposit?.paidInFull ? "Session paid" : "Deposit paid");

/** The receipt's note for a booking paid by a gift code: the code comes back instead of money (`restoredCents`). */
function giftNote(c: Confirm, remind: boolean, soon: boolean) {
  // A deposit gift leaves the balance for the day; a full one leaves nothing.
  const code = `${c.deposit?.gift}${c.deposit?.paidInFull ? (c.due ? `, which covers the session. Your extras, $${c.due}, are due after the shoot` : ", in full. Nothing is due on the day") : `. ${balanceLine(c)}`}`;
  const first = c.firstStart && c.firstStart !== c.start ? c.firstStart : undefined;
  if (remind)
    return `Paid with gift code ${code}. It is under 24 hours now, so the session can no longer be moved and a cancellation does not restore the code.`;
  if (soon) return `Paid with gift code ${code}. Cancel 24 hours or more before and I restore the code. Under 24 hours it is used.`;
  if (first)
    return `Paid with gift code ${code}. The code moved with the new date. ${
      refundShare({ start: c.start, firstStart: first, fee: c.deposit?.fee })
        ? `A cancellation is judged by the time you first booked, ${timeRange(first)}: 24 hours or more before it, I restore the code. Under 24 hours it is used.`
        : `The time you first booked, ${timeRange(first)}, is under 24 hours away, so a cancellation no longer restores the code.`
    }`;
  return `Paid with gift code ${code}. Cancel 24 hours or more before and I restore the code. Under 24 hours it is used. You can move it up to two times, until 24 hours before, and the code moves with it.`;
}

export function confirmMail(c: Confirm) {
  const at = timeRange(c.start, c.end);
  // A mini reads "your mini session", not "your valentine's minis session"; it is paid in full, so "payment", not "deposit".
  const kind = c.full ? "mini" : sessionWord(c.session);
  const pay = c.full ? "payment" : "deposit";
  const remind = c.kind === "reminder";
  const soon = c.kind === "headsup";
  // What an early cancel returns: 90% since the booking fee, the whole deposit on a booking made before it.
  const top = c.deposit?.fee ? "90% back" : "a full refund";
  const judged = new Date(Math.min(Date.parse(c.start), Date.parse(c.firstStart ?? c.start)) - REFUND_HOURS * 36e5).toISOString();
  const hour = pacificFormat({ hour: "numeric", minute: "2-digit" }).format(new Date(c.start));
  const head = remind ? (c.call ? "Talk tomorrow." : "See you tomorrow.") : soon ? "Coming up." : "You’re in.";
  const lead = soon
    ? `${first(c.name)}, your ${kind} session is on ${at}.`
    : remind
      ? c.call
        ? `${first(c.name)}, your ${c.session.toLowerCase()} is tomorrow at ${hour}.${c.where?.startsWith("http") ? " The Meet link is below." : ""}`
        : `${first(c.name)}, your ${kind} session is tomorrow at ${hour}. Give yourself time to get there.`
      : c.call
        ? `Thanks, ${first(c.name)}. Your ${c.session.toLowerCase()} is booked. ${c.where?.startsWith("http") ? "Join with the Meet link below at that time." : c.via === "Video" ? "I’ll email you the video link before the call." : "I’ll call you then."}`
        : c.full
          ? `Thanks, ${first(c.name)}. Your spot in ${c.session} is booked and paid. See you there.`
          : `Thanks, ${first(c.name)}. Your ${sessionWord(c.session)} session is booked. I’ll call you before the day to go over the concept${c.due == null ? ", rate," : ""} and schedule.${atStudio(c.where) ? " I send the studio address myself, separately from this email." : ""}`;
  // The length as the booking card says it: "Sat, Nov 8, 10:00 to 11:00 AM PST, 60 minutes".
  const mins = c.end ? Math.round((+new Date(c.end) - +new Date(c.start)) / 60000) : 0;
  const rows: [string, string][] = [
    ["Session", c.session],
    ["When", mins > 0 ? `${at}, ${duration(mins)}` : at],
    ...(c.where ? [["Where", c.where] as [string, string]] : []),
    ...(c.added ? [["Extras", c.added.join(", ")] as [string, string]] : []),
    ...(c.photos ? [["Photos", c.photos] as [string, string]] : []),
    ["Booking", c.uid.slice(0, 8)],
  ];
  const usd = c.deposit?.amount ?? LEGACY_DEPOSIT;
  // A mini has no balance after it.
  const balance = c.full ? "" : `${balanceLine(c)}. `;
  // A mini's own rule (`MINI_REFUND_HOURS`): the whole payment back 7 days or more before, then one move or someone in your place.
  const send = "To send someone in your place, reply to this email with their name.";
  const miniNote = () => {
    if ((c.moves ?? 0) >= MINI_MOVES) {
      const back = refundShare({ start: c.start, firstStart: c.firstStart, full: true });
      return `The payment moved with the new time. A mini moves once, so this time stays. ${
        back
          ? `A cancellation refunds it in full until 7 days before the time you first booked, ${timeRange(c.firstStart ?? c.start)}.`
          : "It is no longer refundable."
      } ${send}`;
    }
    if (remind) return `It is under 24 hours now, so the session can no longer be moved and a cancellation keeps the payment. ${send}`;
    if (soon)
      return `It is under 7 days now, so a cancellation keeps the payment. You can still move your time once, or send someone in your place. ${send}`;
    return `${MINI_POLICY} ${send}`;
  };
  const paid = c.deposit && {
    rows: [
      ["Paid", pacificFormat({ month: "short", day: "numeric", year: "numeric" }).format(new Date(c.deposit.at))],
      ...(c.deposit.gift
        ? [["Gift code", c.deposit.gift]]
        : [...(c.deposit.card ? [["Card", c.deposit.card]] : []), ["Ref", c.deposit.ref.slice(0, 11)]]),
    ] as [string, string][],
    // The site's own engine refunds by Julian's rule (`refundShare`, `lib/booking/rules.ts`).
    note: c.deposit.gift
      ? giftNote(c, remind, soon)
      : c.full
      ? miniNote()
      : remind
        ? `It is under 24 hours now, so the session can no longer be moved and a cancellation keeps the ${pay}.`
        : soon
          ? `Until ${timeRange(judged)} you can cancel for ${top}. After that a cancellation returns 70%, and nothing in the last 24 hours.`
          : c.firstStart && c.firstStart !== c.start
            ? `${balance}The ${pay} moved with the new date. ${(() => {
                const share = refundShare({ start: c.start, firstStart: c.firstStart, fee: c.deposit?.fee });
                return share >= EARLY_SHARE
                  ? `A cancellation is judged by the time you first booked, ${timeRange(c.firstStart)}: ${top} 48 hours or more before it, 70% back 24 hours or more before, nothing after.`
                  : share === PART_SHARE
                    ? `A cancellation now refunds 70% of it: the time you first booked, ${timeRange(c.firstStart)}, was under 48 hours away.`
                    : `It is no longer refundable: the time you first booked, ${timeRange(c.firstStart)}, was under 24 hours away.`;
              })()}`
            : `${balance}Cancel 48 hours or more before for ${top}, or 24 hours or more before for 70% back. Under 24 hours it is not refunded. You can move it up to two times, until 24 hours before, and the ${pay} moves with it.`,
  };
  const links = c.manage;
  const preheader = `${c.session}, ${pacificFormat({ weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(c.start)).replace(/ /g, " ")}.${c.deposit ? (c.full || c.deposit.paidInFull ? ` ${paidHead(c)}, $${usd}.` : ` Deposit of $${usd} ${c.deposit.gift ? "paid with a gift code" : "received"}.`) : ""}`;

  const rule = "border-top:1px solid rgba(0,0,0,0.12)";
  const muted = "color:#515354";
  const fg = "color:#141211";
  const accent = "color:#007a7b";
  const label = `font-size:11px;letter-spacing:0.14em;text-transform:uppercase;${accent}`;
  const detail = rows
    .map(
      ([k, v], i) =>
        `<tr><td class="muted${i ? " rule" : ""}" style="${muted};padding:12px 0;width:38%;vertical-align:top${i ? `;${rule}` : ""}">${k}</td><td class="fg${i ? " rule" : ""}" style="${fg};padding:12px 0${i ? `;${rule}` : ""}">${esc(v)}</td></tr>`,
    )
    .join("");
  const receipt = paid
    ? `<tr><td class="rule" style="${rule};padding-top:28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="mono" style="font-size:13px;line-height:1.5">
<tr><td colspan="2" class="accent" style="${label};padding-bottom:6px">${paidHead(c)}</td></tr>
<tr><td class="fg" style="${fg};font-size:22px;padding-bottom:10px">$${usd}.00</td><td></td></tr>
${paid.rows.map(([k, v]) => `<tr><td class="muted" style="${muted};padding:3px 0;width:38%">${k}</td><td class="fg" style="${fg};padding:3px 0">${esc(v)}</td></tr>`).join("")}
<tr><td colspan="2" class="muted" style="${muted};padding:14px 0 28px;line-height:1.65">${paid.note}</td></tr>
</table></td></tr>`
    : "";

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>You’re booked: ${esc(c.session)}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>body{margin:0;padding:0;background:#ebedef}.mono{font-family:'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace}
@media (prefers-color-scheme: dark){body,.page{background:#0b0a09!important}.fg{color:#f1f0ed!important}.muted{color:#92908d!important}.accent{color:#50b7b7!important}.rule{border-color:rgba(255,255,255,0.11)!important}${SIG_DARK}}</style>
</head><body>
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#ebedef"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px" class="mono">
<tr><td class="mono accent" style="${label};padding-bottom:10px">${remind ? "Tomorrow" : soon ? "In three days" : "Booked"}</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;${fg};padding-bottom:16px">${head}</td></tr>
<tr><td class="mono muted" style="font-size:13px;line-height:1.65;${muted};padding-bottom:32px">${esc(lead)}</td></tr>
<tr><td class="rule" style="${rule}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="mono" style="font-size:13px;line-height:1.5">${detail}</table></td></tr>
${receipt}
${links ? `<tr><td class="rule" style="${rule};padding:22px 0 0"><a href="${links.reschedule}" class="mono accent" style="${accent};font-size:13px;text-decoration:none">Reschedule</a><span class="muted" style="${muted};font-size:13px">&nbsp;|&nbsp;</span><a href="${links.cancel}" class="mono accent" style="${accent};font-size:13px;text-decoration:none">Cancel</a></td></tr>` : ""}
<tr><td class="mono muted" style="font-size:12px;line-height:1.65;${muted};padding-top:40px">Questions? Reply to this email.<br>${SIG_HTML}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    head,
    "",
    lead,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(paid ? ["", `${paidHead(c)}: $${usd}.00`, ...paid.rows.map(([k, v]) => `${k}: ${v}`), paid.note] : []),
    ...(links ? ["", `Reschedule: ${links.reschedule}`, `Cancel: ${links.cancel}`] : []),
    "",
    "Questions? Reply to this email.",
    SIG_TEXT,
  ].join("\n");

  return {
    subject: remind ? `Tomorrow: ${c.session}, ${hour}` : soon ? `Coming up: ${c.session}, ${at}` : `Booked: ${c.session}, ${at}`,
    html,
    text,
  };
}

/** The subject it sent, for the lead log; null when the mail did not go out. */
export async function sendConfirm(mailer: CloudflareEnv["CLIENT_EMAIL"] | undefined, c: Confirm): Promise<string | null> {
  if (!mailer || !c.email) return null;
  const head = { to: { email: c.email, name: c.name }, from: FROM, replyTo: REPLY_TO };
  const mail = confirmMail(c);
  try {
    await mailer.send({ ...head, ...mail });
    return mail.subject;
  } catch (e) {
    console.error("confirm mail", String(e));
    // Once more: it is the client's only word that they are booked.
    try {
      await mailer.send({ ...head, ...mail });
      return mail.subject;
    } catch (e2) {
      console.error("confirm mail, again", String(e2));
      return null;
    }
  }
}

/** The cancel note's subject, for the lead desk's log too. */
export const cancelledSubject = (c: { session: string; start: string; end?: string }) =>
  `Canceled: ${c.session}, ${timeRange(c.start, c.end)}`;

/** What the cancel note says about the money: which line, the deposit in dollars and the dollars that went back. */
export type CancelMoney = {
  refund: "refunded" | "early" | "part" | "kept" | "none" | "late" | "mine" | "mineFree" | "gift";
  usd: number;
  back: number;
  /** A booking paid by a gift code: what became of the code (no card, nothing refunded). */
  gift?: { code: string; state: "restored" | "expired" | "kept" | "late" | "void"; cents: number; expires: string; mine: boolean; sessionType?: string };
};

/** What the cancel note says about a gift code. The client's cancel and the desk's differ only in the opening apology. */
function giftCancelText(g: NonNullable<CancelMoney["gift"]>) {
  const sorry = g.mine ? "I had to cancel this one, and I’m sorry for the change. " : "";
  const until = giftDate(g.expires);
  return {
    restored: `${sorry}Your gift code was restored, not refunded to a card. Code: ${g.code}, worth $${g.cents / 100}, good until ${until}. It works for ${giftWhat(g.sessionType)} at juliangigola.com/book.`,
    expired: `${sorry}I restored your gift code ${g.code}, but it expired on ${until}, so it can no longer be used.`,
    kept: `It was under 24 hours before the session as first booked, so your gift code ${g.code} was used and is not restored.`,
    void: `${sorry}Your gift code ${g.code} cannot be restored, because the gift was refunded.`,
    late: `${sorry}Your gift code did not restore on its own. I’ll restore it by hand and email you.`,
  }[g.state];
}

/** The client's note that a booking is cancelled, plain, from book@. A failed send is logged, never a failed cancel. Whether it went out. */
export async function sendCancelled(
  mailer: CloudflareEnv["CLIENT_EMAIL"] | undefined,
  c: { name: string; email: string; session: string; start: string; end?: string; full?: boolean },
  { refund, usd, back, gift }: CancelMoney,
): Promise<boolean> {
  if (!mailer || !c.email) return false;
  // A mini was paid in full: "payment", not "deposit".
  const pay = c.full ? "payment" : "deposit";
  const money = {
    refunded: `Your $${usd} ${pay} is refunded to your card. Banks take 5 to 10 days to show it.`,
    late: "The refund did not go through on its own. I’ll send it by hand and email you.",
    early: `${usdTrim(back)} of your $${usd} ${pay} is refunded to your card. ${usdTrim(usd - back)} is kept as the booking fee. Banks take 5 to 10 days to show it.`,
    mine: `I had to cancel this one, and I’m sorry for the change. Your $${usd} ${pay} is refunded in full to your card. Banks take 5 to 10 days to show it.`,
    mineFree: "I had to cancel this one, and I’m sorry for the change.",
    part: `It was under 48 hours before the session as first booked, so ${usdTrim(back)} of your $${usd} ${pay} is refunded to your card and ${usdTrim(usd - back)} is kept. Banks take 5 to 10 days to show it.`,
    kept: `It was under ${c.full ? "7 days" : "24 hours"} before the session as first booked, so the $${usd} ${pay} is not refunded.`,
    none: "",
    gift: gift ? giftCancelText(gift) : "",
  }[refund];
  const text = [
    `Hi ${first(c.name)},`,
    "",
    `Your ${c.full ? "mini session" : c.session.toLowerCase()} on ${timeRange(c.start, c.end)} is canceled.`,
    money,
    "",
    `Book another time: ${SITE}/book`,
    "",
    "Questions? Reply to this email.",
    SIG_TEXT,
  ]
    .filter((l, i, a) => l || a[i - 1])
    .join("\n");
  try {
    await mailer.send({ to: { email: c.email, name: c.name }, from: FROM, replyTo: REPLY_TO, subject: cancelledSubject(c), text });
    return true;
  } catch (e) {
    console.error("cancel mail", String(e));
    return false;
  }
}

/** The photos line for a new booking. None for an earlier client: their gallery has other terms (`lib/proofs/terms.ts`).
    Read after the booking is filed, so its own event is on the lead. */
async function photosLine(env: BookingEnv, r: BookingRecord) {
  const line = r.call ? undefined : morePhotos(promises(r.slug, r.extras));
  const seal = line ? await sealerFor(env) : null;
  if (!seal || !env.INBOX) return undefined;
  return (await termsFor(env.INBOX, seal, r.email)).price === EXTRA_PHOTO ? `${pairOf(r.slug, r.extras) === "editorial" ? `${DIGITALS_GETS}, and ` : ""}${line}` : undefined;
}

/** After a booking: file it on the lead desk, mail the client their "You’re in.", log that mail on the lead.
    Each step is awaited in turn, the log after the filing so the mail lands on its row. A caller that must not
    wait (the free call) hands the whole of it to `waitUntil`. `confirm` is built once the filing is done. */
export async function afterBooked(
  env: BookingEnv,
  r: BookingRecord,
  confirm: () => Promise<Confirm>,
  o: { deposit?: string; email?: string } = {},
) {
  await recordBooking(env, r, o.deposit);
  const sent = await sendConfirm(env.CLIENT_EMAIL, { ...(await confirm()), photos: await photosLine(env, r) });
  if (sent) await logMail(env, o.email ?? r.email, sent, { to: "client", kind: "confirm", booking: r.id });
}

/** After a client moves a booking: a line on the lead, a mail to hello@ (with the refund it now earns when that
    dropped), the client's new "You’re in." with fresh links, and its log. `was`: the booking before the move. */
export async function afterRescheduled(env: BookingEnv, r: BookingRecord, was: BookingRecord) {
  const who = { name: r.name, email: r.email };
  const what = [r.session, whenPT(was.start), r.name].join(", ");
  await recordLead(env, r.email, {
    event: { at: new Date().toISOString(), kind: "reschedule", ref: `${r.id}:${r.start}`, note: whenPT(r.start) },
    when: r.start,
  });
  await alertAndLog(
    env,
    `Rescheduled: ${what}`,
    [
      `${r.name} <${r.email}>`,
      `Moved to ${whenPT(r.start)} by the client. The calendar is updated.`,
      ...(r.intent && miniOf(r.slug)
        ? [
            `That was its one move.${refundShare({ ...r, full: true }) ? "" : ` The payment is no longer refundable: first booked for ${whenPT(r.firstStart ?? r.start)}, under 7 days away.`}`,
          ]
        : r.intent && refundShare(r) <= PART_SHARE
          ? [
              refundShare(r)
                ? `A cancellation now refunds 70% of the deposit: first booked for ${whenPT(r.firstStart ?? r.start)}, under 48 hours away.`
                : `The deposit is no longer refundable: first booked for ${whenPT(r.firstStart ?? r.start)}, under 24 hours away.`,
            ]
          : []),
    ],
    { who, log: { kind: "reschedule", booking: r.id } },
  );
  const sent = await sendConfirm(env.CLIENT_EMAIL, confirmOf(r, await manageLinks(env.BOOKING_SECRET, r)));
  if (sent) await logMail(env, r.email, sent, { to: "client", kind: "reschedule", booking: r.id });
}
