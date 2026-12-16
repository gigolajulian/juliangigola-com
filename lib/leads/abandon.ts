import { sealerFor } from "@/lib/seal";
import { abandonNote, type ParsedAbandon } from "@/lib/booking/abandon";
import { SESSIONS } from "@/lib/booking/catalog";
import { EVENTS } from "@/lib/booking/rules";
import { CLIENT_FROM, clientReplyTo } from "@/lib/email/client-mail";
import { SIG_DARK, SIG_HTML, SIG_TEXT } from "@/lib/email/email-signature";
import { whenPT } from "@/lib/time-zone";
import { logged } from "@/lib/utils";
import { mailable } from "./lead-crm";
import { isGone, leadSummaries, readLead, recordLead, type LeadStore } from "./lead-store";
import { ABANDON_MAIL } from "./leads";

/* ── a lead from someone who left the booking page ───────────────
 * `recordAbandon` keeps the person who typed their email on a paid session's details step and left
 * (`app/api/book/abandon`): a new lead at Inquiry marked `abandoned`, or a line on the lead they already have.
 * Someone deleted for good (`gone:`) is never made again. A booking, an inquiry or any word between them ends the
 * mark (`SUPERSEDES`, lib/leads/leads.ts), so the deposit path is untouched.
 *
 * `sendAbandonMails` is the one follow-up, ABANDON_HOURS later, from book@ like every client mail. OFF: it needs the
 * Worker var ABANDON_MAIL_ON = "1". It claims the lead before it sends (the mail event sets `abandoned.mailed`, once),
 * so nobody is mailed twice; a send that then fails is logged and not tried again. The booking Worker's ten-minute run
 * asks for it (`worker/index.ts` -> /api/leads/abandon). No time is held for an unpaid visitor (a hold starts at
 * /api/deposit and lasts ten minutes), so the mail says "pick up where you left off" and never "held".
 * ─────────────────────────────────────────────────────────────── */

/** Hours after leaving before the follow-up goes. */
export const ABANDON_HOURS = 2;
/** Past this many hours a leave is never mailed, so turning the flag on late writes to nobody from last week. */
export const ABANDON_WINDOW_HOURS = 24;
/** New people kept a day through the beacon: it has no Turnstile, so this is the flood ceiling. */
export const ABANDON_DAILY_CAP = 100;
const PER_RUN = 20;
const SITE = "https://juliangigola.com";

export const abandonMailOn = (env: { ABANDON_MAIL_ON?: string }) => env.ABANDON_MAIL_ON === "1";

/* ── the lead ─────────────────────────────────────────────────── */

/** What happened to a beacon, for the route's log and the tests. The visitor is always told ok. */
export type Kept = "kept" | "same" | "gone" | "capped" | "off" | "failed";

export async function recordAbandon(env: LeadStore, a: Extract<ParsedAbandon, { ok: true }>, now = Date.now()): Promise<Kept> {
  const kv = env.INBOX;
  const seal = await sealerFor(env);
  if (!kv || !seal) return "off";
  if (await isGone(kv, seal, a.email)) return "gone";
  // shortcut: read then write, so a burst can pass the cap by a few; the per-address and per-network limits sit in front.
  const capKey = `abandon:cap:${new Date(now).toISOString().slice(0, 10)}`;
  const used = Number((await kv.get(capKey)) ?? 0);
  if (used >= ABANDON_DAILY_CAP) return "capped";
  const r = await recordLead(env, a.email, {
    event: { at: new Date(now).toISOString(), kind: "abandoned", ref: `${a.slug}|${a.slot ?? ""}`, note: abandonNote(a.slug, a.slot) },
    ...(a.name ? { name: a.name } : {}),
    kind: a.slug,
    source: a.source ?? "Booking page",
    ...(a.phone ? { phone: a.phone } : {}),
    abandoned: { slug: a.slug, ...(a.slot ? { slot: a.slot } : {}) },
  });
  if (r.status === "written") await kv.put(capKey, String(used + 1), { expirationTtl: 2 * 86400 }).catch(logged("abandon cap"));
  return r.status === "written" ? "kept" : r.status === "same" ? "same" : "failed";
}

/* ── the mail ─────────────────────────────────────────────────── */

/** The page that books an event slug: /book/studio-digitals for "digitals". `/book` when none does. */
export const bookLink = (slug: string) => {
  const s = Object.values(SESSIONS).find((x) => x.cal?.split("/")[1] === slug);
  return `${SITE}/book${s ? `/${s.slug}` : ""}`;
};

/**
 * The follow-up for a session left at its details step. Fixed words, the session and the time only: it goes to whatever
 * address was typed, so nothing typed (name, notes) is in it (as `lib/leads/got-it.ts`). `heldUntil` (ms) is the end of a
 * hold on that time, and the only way "held" is written; the job never passes it, since a hold belongs to a card being
 * paid (`holdOwn`), never to someone who has not reached the deposit.
 */
export function abandonMail(a: { slug: string; slot?: string; heldUntil?: number }, now = Date.now()) {
  const title = (EVENTS[a.slug]?.title ?? "session").toLowerCase();
  const subject = `Your ${title} booking`;
  const link = bookLink(a.slug);
  const head = "Pick up where you left off.";
  const started = `You started booking ${title} with me and stopped before the deposit.`;
  const when = a.slot && Date.parse(a.slot) > now ? whenPT(a.slot) : "";
  const picked = when ? `You had picked ${when}. ` : "";
  const hold = a.heldUntil && a.heldUntil > now ? `That time is held until ${whenPT(new Date(a.heldUntil).toISOString())}.` : "I do not hold a time until the deposit is paid, so check it is still open.";
  const why = "I wrote because you left your email on the details step. This is the only email I will send about it, so ignore it if you changed your mind.";

  const rule = "border-top:1px solid rgba(0,0,0,0.12)";
  const muted = "color:#515354";
  const fg = "color:#141211";
  const accent = "color:#007a7b";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${subject}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>body{margin:0;padding:0;background:#ebedef}.mono{font-family:'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace}
@media (prefers-color-scheme: dark){body,.page{background:#0b0a09!important}.fg{color:#f1f0ed!important}.muted{color:#92908d!important}.accent{color:#50b7b7!important}.rule{border-color:rgba(255,255,255,0.11)!important}${SIG_DARK}}</style>
</head><body>
<div style="display:none;max-height:0;overflow:hidden">${started}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#ebedef"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px" class="mono">
<tr><td class="mono accent" style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;${accent};padding-bottom:10px">Your booking</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;${fg};padding-bottom:16px">${head}</td></tr>
<tr><td class="mono muted" style="font-size:13px;line-height:1.65;${muted};padding-bottom:28px">${started} ${picked}${hold}</td></tr>
<tr><td class="mono muted rule" style="${rule};padding-top:20px;font-size:13px;${muted}"><a href="${link}" class="accent" style="${accent};text-decoration:none">Pick up where you left off</a></td></tr>
<tr><td class="mono muted" style="font-size:12px;line-height:1.65;${muted};padding-top:28px">${why}</td></tr>
<tr><td class="mono muted" style="font-size:12px;line-height:1.65;${muted};padding-top:28px">Questions? Reply to this email.<br>${SIG_HTML}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [started, `${picked}${hold}`.trim(), "", `Pick up where you left off: ${link}`, "", why, "", "Questions? Reply to this email.", SIG_TEXT].join("\n");
  return { subject, html, text };
}

export type AbandonEnv = LeadStore & { CLIENT_EMAIL?: CloudflareEnv["CLIENT_EMAIL"]; ABANDON_MAIL_ON?: string };

/** Mails the leavers due now, once each. Returns how many went out; `off` when the flag is not "1". Never throws. */
export async function sendAbandonMails(env: AbandonEnv, now = Date.now()): Promise<{ off: boolean; sent: number }> {
  if (!abandonMailOn(env)) return { off: true, sent: 0 };
  const kv = env.INBOX;
  const seal = await sealerFor(env);
  if (!kv || !seal || !env.CLIENT_EMAIL) return { off: false, sent: 0 };
  let sent = 0;
  try {
    const early = new Date(now - ABANDON_WINDOW_HOURS * 3600e3).toISOString();
    const late = new Date(now - ABANDON_HOURS * 3600e3).toISOString();
    const { leads } = await leadSummaries(kv, seal, now);
    const due = leads.filter(
      (l) => l.id && l.abandoned && !l.abandoned.mailed && !l.trashedAt && !l.archivedAt && l.abandoned.at > early && l.abandoned.at <= late,
    );
    for (const row of due.slice(0, PER_RUN)) {
      // The whole record, read fresh: the summary may be a write behind.
      const lead = await readLead(kv, seal, row.id!).catch(logged("abandon read", row.id!));
      const a = lead?.abandoned;
      if (!lead || !a || a.mailed || !mailable(lead.email) || (await isGone(kv, seal, lead.email))) continue;
      const mail = abandonMail(a, now);
      // Claim first: written means this run is the one that sends.
      const claim = await recordLead(env, lead.email, {
        event: { at: new Date(now).toISOString(), kind: "mail", note: mail.subject, mail: { to: "client", kind: ABANDON_MAIL } },
      });
      if (claim.status !== "written") continue;
      try {
        await env.CLIENT_EMAIL.send({ to: { email: lead.email }, from: CLIENT_FROM, replyTo: clientReplyTo(), ...mail });
        sent++;
      } catch (e) {
        console.error("abandon mail", String(e));
      }
    }
  } catch (e) {
    console.error("abandon mails", String(e));
  }
  return { off: false, sent };
}
