/* ── the visitor's "got it" note after an inquiry ─────────────────
 * One short mail from book@ (reply-to per `lib/email/client-mail.ts`) once the inquiry is stored.
 * Fixed text only: it goes to whatever address was typed, so nothing typed
 * (name, details, note) is in it, or the form could mail a stranger a
 * spammer's words (audit 2026-12-07). No reply-time promise (Julian, 2026-12-06). Same look as the booking confirmation
 * (lib/booking/confirm.ts), opening on the label with no name block.
 * A failed send is logged, never a failed inquiry.
 * ─────────────────────────────────────────────────────────────── */

import { SIG_DARK, SIG_HTML, SIG_TEXT } from "@/lib/email/email-signature";
import { CLIENT_FROM, clientReplyTo } from "@/lib/email/client-mail";

const FROM = CLIENT_FROM;
const REPLY_TO = clientReplyTo();
const CALL = "https://juliangigola.com/book/consultation";
export function gotItMail() {
  const head = "Thanks. I have your note.";
  const lead = "I read every inquiry myself. If you did not write to me, you can ignore this email.";
  const subject = "Got your note";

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
<div style="display:none;max-height:0;overflow:hidden">I have your note.</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#ebedef"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px" class="mono">
<tr><td class="mono accent" style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;${accent};padding-bottom:10px">Got it</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;${fg};padding-bottom:16px">${head}</td></tr>
<tr><td class="mono muted" style="font-size:13px;line-height:1.65;${muted};padding-bottom:28px">${lead}</td></tr>
<tr><td class="mono muted rule" style="${rule};padding-top:20px;font-size:13px;${muted}">Rather talk it through? <a href="${CALL}" class="accent" style="${accent};text-decoration:none">Book a free 15-minute call</a></td></tr>
<tr><td class="mono muted" style="font-size:12px;line-height:1.65;${muted};padding-top:40px">Questions? Reply to this email.<br>${SIG_HTML}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    head,
    "",
    lead,
    "",
    `Rather talk it through? Book a free 15-minute call: ${CALL}`,
    "",
    "Questions? Reply to this email.",
    SIG_TEXT,
  ].join("\n");

  return { subject, html, text };
}

/** The subject it sent, for the lead log; null when nothing went out. Never throws. */
export async function sendGotIt(mailer: CloudflareEnv["CLIENT_EMAIL"] | undefined, q: { email: string }): Promise<string | null> {
  if (!mailer || !q.email.includes("@")) return null;
  const mail = gotItMail();
  try {
    // No typed name on the To line either.
    await mailer.send({ to: { email: q.email }, from: FROM, replyTo: REPLY_TO, ...mail });
    return mail.subject;
  } catch (e) {
    console.error("contact: got-it mail", String(e));
    return null;
  }
}
