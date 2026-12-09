import { googleApi } from "@/lib/google";
import { bodyHtml, PLAIN_SIGNATURE, SIGNATURE_FALLBACK } from "./html";

export { bodyHtml, PLAIN_SIGNATURE, SIGNATURE_FALLBACK };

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

const DAY_MS = 864e5;
let held: { html: string; until: number } | null = null;
/** Drops the cached signature (tests). */
export const forgetSignature = () => (held = null);

/** hello@'s default Gmail signature ("Julian 06"), read live and kept a day; the recorded copy when Gmail can't be read. */
export async function signature(secret: string | undefined, now = Date.now()): Promise<string> {
  if (held && now < held.until) return held.html;
  try {
    const s = await googleApi<{ signature?: string }>(secret, `${GMAIL}/settings/sendAs/${encodeURIComponent(ME)}`);
    if (s.signature?.trim()) return (held = { html: s.signature.trim(), until: now + DAY_MS }).html;
  } catch (e) {
    console.error("mail: signature from Gmail", String(e));
  }
  return SIGNATURE_FALLBACK;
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
