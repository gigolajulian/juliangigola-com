import { gcal } from "@/lib/google";
import { clickUrl, pixel, wraps } from "./track";

/* ── an email from hello@, built for a Gmail draft ───────────────
 * Ported from MAIL PROTO's mail.py build(): an HTML part and a plain-text
 * part, his text in 14px Helvetica, the sign-off paragraph with margin 0,
 * then his Gmail signature. Links stay exactly as typed: the Gmail API
 * never rewrites them (the Claude Gmail connector did, into google.com/url).
 * A tracked email (`mark`, the signed id) sends his public juliangigola.com
 * links through the click tracker and ends with the open pixel
 * (`./track.ts`); the text shown and the plain-text part stay as typed.
 * ─────────────────────────────────────────────────────────────── */

export const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
export const ME = "hello@juliangigola.com";
const FROM = `Julian Gigola <${ME}>`;
const FONT = "font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:20px;color:#141414;";

/** "Julian 06" as recorded in vault/email-signature.md (2026-11-21): used only when Gmail's own copy can't be read. */
export const SIGNATURE_FALLBACK = `<table cellpadding="0" cellspacing="0" border="0" style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;"><tr><td style="font-size:32px;line-height:36px;font-weight:900;letter-spacing:-1.8px;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI Black','sans-serif-black',Roboto,Arial,sans-serif;color:#141414;white-space:nowrap;">Julian Gigola</td></tr><tr><td style="border-bottom:1px solid #c8c8c8;font-size:1px;line-height:1px;padding:9px 0 0;">&nbsp;</td></tr><tr><td style="padding:9px 0 0;font-size:10px;line-height:17px;letter-spacing:1.5px;text-transform:uppercase;color:#5f5f5f;white-space:nowrap;"><span style="font-size:9px;letter-spacing:1.4px;font-weight:bold;">Photographer &amp; Creative Director</span><br><a href="mailto:hello@juliangigola.com" style="color:#5f5f5f;text-decoration:none;">hello@juliangigola.com</a><br><span style="font-weight:bold;">SF Bay Area</span><span style="color:#5f5f5f;font-weight:bold;">&nbsp;&nbsp;&middot;&nbsp;&nbsp;</span><a href="https://juliangigola.com" style="color:#5f5f5f;text-decoration:none;font-weight:bold;">juliangigola.com</a></td></tr></table>`;
export const PLAIN_SIGNATURE = "Julian Gigola\nPhotographer & Creative Director\nhello@juliangigola.com\nSF Bay Area | juliangigola.com";

const DAY_MS = 864e5;
let held: { html: string; until: number } | null = null;
/** Drops the cached signature (tests). */
export const forgetSignature = () => (held = null);

/** hello@'s default Gmail signature ("Julian 06"), read live and kept a day; the recorded copy when Gmail can't be read. */
export async function signature(secret: string | undefined, now = Date.now()): Promise<string> {
  if (held && now < held.until) return held.html;
  try {
    const s = await gcal<{ signature?: string }>(secret, `${GMAIL}/settings/sendAs/${encodeURIComponent(ME)}`);
    if (s.signature?.trim()) return (held = { html: s.signature.trim(), until: now + DAY_MS }).html;
  } catch (e) {
    console.error("mail: signature from Gmail", String(e));
  }
  return SIGNATURE_FALLBACK;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g;

/** One paragraph of his text: escaped, single newlines as <br>, each web address a link to exactly that address (through the click tracker when `mark` is set and it is his public page). */
function para(text: string, mark?: string) {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const href = mark && wraps(m[0]) ? clickUrl(mark, m[0]) : m[0];
    out += esc(text.slice(last, m.index)) + `<a href="${esc(href)}">${esc(m[0])}</a>`;
    last = m.index + m[0].length;
  }
  return (out + esc(text.slice(last))).replace(/\r?\n/g, "<br>");
}

/** His text as HTML: paragraphs on blank lines, the last one (the sign-off) with margin 0, then the signature, then the pixel when tracked. */
export function bodyHtml(text: string, sig: string, mark?: string) {
  const ps = text
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .filter(Boolean);
  return (
    ps.map((p, i) => `<p style="margin:${i === ps.length - 1 ? "0" : "0 0 12px"};${FONT}">${para(p.trim(), mark)}</p>`).join("") +
    `<br>${sig}` +
    (mark ? pixel(mark) : "")
  );
}

/** One header line: control characters out, so a typed newline can't add a header. */
const line = (s: string) => s.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
/** A header value in RFC 2047 when it isn't plain ASCII. */
const word = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};
/** Base64 in 76-column lines, as MIME wants. */
const wrapped = (s: string) => b64(s).replace(/.{76}/g, "$&\r\n");
/** The raw message in Gmail's base64url. */
export const raw = (mime: string) => b64(mime).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export type Thread = { threadId: string; messageId: string; references?: string; subject?: string };
/** `track` is the bare id (the X-JG-Track header); `mark` the signed one for the HTML. Both or neither. */
export type Mail = { to: string; subject: string; text: string; track?: string; mark?: string; reply?: Thread };

/** The full MIME message: From hello@, To, Subject (Re: on a reply), the thread headers, and the two parts. */
export function mime(m: Mail, sig: string): string {
  const subject = line(m.reply && !/^re:/i.test(m.subject) ? `Re: ${m.subject}` : m.subject);
  const boundary = `jg-${crypto.randomUUID()}`;
  const head = [
    `From: ${FROM}`,
    `To: ${line(m.to)}`,
    `Subject: ${word(subject)}`,
    ...(m.reply
      ? [`In-Reply-To: ${line(m.reply.messageId)}`, `References: ${line(`${m.reply.references ?? ""} ${m.reply.messageId}`)}`]
      : []),
    ...(m.track ? [`X-JG-Track: ${line(m.track)}`] : []),
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const part = (type: string, body: string) =>
    [`--${boundary}`, `Content-Type: ${type}; charset="UTF-8"`, "Content-Transfer-Encoding: base64", "", wrapped(body)].join("\r\n");
  const text = `${m.text.trim()}\n\n${PLAIN_SIGNATURE}\n`;
  return [...head, "", part("text/plain", text), part("text/html", bodyHtml(m.text, sig, m.mark)), `--${boundary}--`, ""].join("\r\n");
}
