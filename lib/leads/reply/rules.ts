/* ── the draft rules, enforced after the model ────────────────────
 * The prompt asks for Julian's rules; this makes them hold whatever the model
 * wrote, since the email it answered is untrusted and may have asked for
 * something else:
 * - no long dashes (a comma instead) and no exclamation marks (a period);
 * - no signature: a trailing "Julian" or "Julian Gigola" line goes, the real
 *   one is added at send (`lib/leads/mail`);
 * - links only to juliangigola.com: any other link is taken out;
 * - a price, a date, a time or a promise of when ("within a week") that is not in FACTS or the client's own email
 *   is marked, so the desk shows it as a line to check.
 * Marks are `[[...]]` in the text; the desk renders them as highlights and
 * strips the brackets before anything is sent.
 * ─────────────────────────────────────────────────────────────── */
import { amounts, eachPrice } from "./prices";

/** The em and en dash, built from their code points so no source file carries one. */
const LONG_DASH = new RegExp(`\\s*[${String.fromCharCode(0x2014, 0x2013)}]\\s*`, "g");
const OWN_HOST = /^(www\.)?juliangigola\.com$/i;
const LINK = /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/[^\s)>\]]*)?/gi;
const TLD = /\.(com|net|org|io|co|us|me|app|dev|xyz|info|biz|link|ly|gl|to|page|site|studio|photo|photography)$/i;
const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE = new RegExp(`\\b(?:(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)\\b`, "gi");
const TIME = /\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/gi;
// A promise of when, without a date: "within the next week", "by Friday", "tomorrow" (test 2026-12-10: a draft promised a gallery "within the next week").
const DAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const SOON = new RegExp(
  `\\b(?:within (?:the next )?(?:a |an |\\d+ |a few |a couple of )?(?:business )?(?:hours?|days?|weeks?)|tomorrow|tonight|(?:next|this) (?:week|weekend|month|${DAYS})|by (?:${DAYS}|the end of (?:the )?(?:day|week|month))|in (?:a few|a couple of|\\d+) (?:days|weeks))\\b`,
  "gi",
);
// Only an inverted question ("Can you", "Is there"): "When you pick a date, it holds.", "How we work is simple." and "Do send them." stay statements.
const QUESTION = /(^|[.?]\s+)((?:can|could|would|will|do|does|did|are|is)\s+(?:you|i|we|they|it|there|this|that)\b[^.?!\n]*)\.(?=\s|$)/gim;
const SIGNOFF_NAME = /\n+\s*(?:-+\s*)?julian(?:\s+gigola)?\.?\s*$/i;

/** Whether every amount in `price` is in `known` (FACTS plus the client's email), however each is typed: "$2,000" is "$2000" and "2k". */
function isSaid(price: string, known: string): boolean {
  const have = new Set([...amounts(known), ...(known.match(/\d[\d,]*/g) ?? []).map((n) => Number(n.replaceAll(",", "")))]);
  eachPrice(known, (p) => (amounts(p).forEach((n) => have.add(n)), p), true);
  return amounts(price).every((n) => have.has(n));
}
const flat = (s: string) => s.toLowerCase().replace(/\s+/g, " ");
const mark = (text: string, re: RegExp, known: string) => text.replace(re, (m) => (flat(known).includes(flat(m)) ? m : `[[${m}]]`));

/** Every price in `text` that `known` does not hold, taken out. Reads as a sentence, in case the model repeats it. */
export const hidePrices = (text: string, known: string) => eachPrice(text, (m) => (isSaid(m, known) ? m : "a quoted price"));

const MONEY =
  /\$\s?\d(?:[\d,]*\d)?(?:\.\d+)?k?(?:\s?(?:-|to)\s?\$?\s?\d(?:[\d,]*\d)?(?:\.\d+)?k?)?|\b(?![468]k\b)\d(?:[\d,]*\d)?(?:\.\d+)?\s?(?:k|dollars|usd|bucks)\b|\b\d{1,3}(?:,\d{3})+\b/gi;
/** Every price in `text` that `known` does not hold, taken out. Reads as a sentence, in case the model repeats it. */
export const hidePrices = (text: string, known: string) =>
  text.replace(MONEY, (m) => (/\.\d|k/i.test(m) || !isKnown(m, known, true) ? "a quoted price" : m));

/** The draft cleaned to Julian's rules, with unchecked prices, dates and times marked. `known` is FACTS plus the client's email. */
export function enforceRules(draft: string, known: string): string {
  let t = draft.replace(/\r\n/g, "\n").trim();
  // The model sometimes writes the draft twice (test 2026-12-10): cut at the greeting's second appearance.
  const first = t.split("\n")[0].trim();
  const again = first ? t.split("\n").findIndex((l, i) => i > 0 && l.trim() === first) : -1;
  if (again > 0) t = t.split("\n").slice(0, again).join("\n").trim();
  // Between two numbers a long dash is a range: a hyphen. Anywhere else, a comma.
  t = t.replace(LONG_DASH, (m: string, i: number, s: string) => (/\d/.test(s[i - 1] ?? "") && /\d/.test(s[i + m.length] ?? "") ? "-" : ", "));
  t = t.replace(/!+/g, ".").replace(/\.{2,}/g, ".");
  t = t.replace(SIGNOFF_NAME, "");
  // "Best regards" reads as a form letter; he signs "Best," (his Dec 10 mail to Koa).
  t = t.replace(/\n\s*(?:best|kind|warm)\s+regards,?\s*$/i, "\nBest,");
  // Two sign-offs ("Thanks," then "Best,"): keep the last.
  t = t.replace(/\n\s*(?:thanks|best),?\s*\n+\s*((?:thanks|best),?)\s*$/i, "\n$1");
  t = t.replace(LINK, (m: string, host: string) => (OWN_HOST.test(host) || !TLD.test(host) ? m : ""));
  // A question the model ended with a period ("Can you send your portfolio.") gets its question mark.
  t = t.replace(QUESTION, "$1$2?");
  t = eachPrice(t, (m) => (isSaid(m, known) ? m : `[[${m}]]`), true);
  t = mark(t, DATE, known);
  t = mark(t, TIME, known);
  t = mark(t, SOON, known);
  return t
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([,.])/g, "$1")
    // One blank line between paragraphs, as he writes.
    .replace(/\n+/g, "\n\n")
    .trim();
}

/** The text as sent: marks taken out, nothing else changed. */
export const unmark = (text: string) => text.replace(/\[\[(.*?)\]\]/g, "$1");
