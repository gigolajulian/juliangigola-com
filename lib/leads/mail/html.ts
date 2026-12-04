import { clickUrl, pixel, wraps } from "./track";

/* ── an email's HTML, with no server parts ───────────────────────
 * His text as the HTML Gmail gets (`./build.ts`), kept apart so the desk's
 * compose sheet previews exactly what goes out.
 * ─────────────────────────────────────────────────────────────── */

const FONT = "font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:20px;color:#141414;";

/** "Julian 06" as recorded in vault/email-signature.md (2026-11-21): used only when Gmail's own copy can't be read. */
export const SIGNATURE_FALLBACK = `<table cellpadding="0" cellspacing="0" border="0" style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;"><tr><td style="font-size:32px;line-height:36px;font-weight:900;letter-spacing:-1.8px;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI Black','sans-serif-black',Roboto,Arial,sans-serif;color:#141414;white-space:nowrap;">Julian Gigola</td></tr><tr><td style="border-bottom:1px solid #c8c8c8;font-size:1px;line-height:1px;padding:9px 0 0;">&nbsp;</td></tr><tr><td style="padding:9px 0 0;font-size:10px;line-height:17px;letter-spacing:1.5px;text-transform:uppercase;color:#5f5f5f;white-space:nowrap;"><span style="font-size:9px;letter-spacing:1.4px;font-weight:bold;">Photographer &amp; Creative Director</span><br><a href="mailto:hello@juliangigola.com" style="color:#5f5f5f;text-decoration:none;">hello@juliangigola.com</a><br><span style="font-weight:bold;">SF Bay Area</span><span style="color:#5f5f5f;font-weight:bold;">&nbsp;&nbsp;&middot;&nbsp;&nbsp;</span><a href="https://juliangigola.com" style="color:#5f5f5f;text-decoration:none;font-weight:bold;">juliangigola.com</a></td></tr></table>`;
export const PLAIN_SIGNATURE = "Julian Gigola\nPhotographer & Creative Director\nhello@juliangigola.com\nSF Bay Area | juliangigola.com";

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
