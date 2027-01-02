/* ── a quote's lines from a session, or from lines given ──────────
 * What the connector's make_quote and make_invoice price with. The server does every sum from the site's own rates
 * (`SESSIONS`, `EXTRA_PRICE`, `EXTRA_PHOTO`), so a model only names the session. Pure, client-safe.
 * ─────────────────────────────────────────────────────────────── */
import { SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { depositWith, EXTRA_PRICE, extraName, offersOf, PAIRS, type ExtraKey } from "@/lib/booking/extras";
import { MAX_INVOICE_ROWS, subtotal, usd, type InvoiceLine } from "@/lib/leads/invoice";
import { BOTH, SITE_RATES, TEST_BOTH } from "@/lib/leads/rates";
import { EXTRA_PHOTO, photoCount } from "@/lib/proofs/extra-photo";
import { SESSION_SHOTS } from "@/lib/leads/plan-frames";

/** The most one quote or invoice made by Claude may come to. His sessions are $300 to $800 and a wedding or brand day a
 *  few thousand, so anything past this is a slip (7250 for 725), never a real job: he makes that one on the desk. */
export const CEILING = 15_000;
/** Lines on a quote, so the invoice it becomes still fits the deposit row (`MAX_INVOICE_ROWS`). */
export const QUOTE_LINES = MAX_INVOICE_ROWS - 1;

/** The sessions a quote names, by the site's slugs, and the two a digitals visit is booked with. */
export const QUOTE_SESSIONS = ["portraits", "headshots", "graduation", "model-test", "studio-digitals", "digitals-and-portraits", "digitals-and-model-test", "weddings"] as const;
export type QuoteSession = (typeof QUOTE_SESSIONS)[number];
/** The extras the booking page sells, by key, named as the desk's Rates page names them: read from the site's one list, so
    a new extra or a new name reaches quotes by itself. The two sessions booked with digitals are sessions here, not extras. */
const EXTRA_NAME = new Map(
  (Object.keys(EXTRA_PRICE) as ExtraKey[])
    .filter((k) => !(PAIRS as readonly string[]).includes(k))
    .flatMap((k) => {
      const name = SITE_RATES.find((r) => r.group === "Extras" && r.id === k)?.name;
      return name ? [[k, name] as const] : [];
    }),
);
/** The line for retouched photos past the session's own count. */
const PHOTOS = "Extra retouched photos";
export const QUOTE_EXTRAS: readonly ExtraKey[] = [...EXTRA_NAME.keys()];

type Priced = { name: string; price: number | null; photos?: string; event: string; shot: keyof typeof SESSION_SHOTS };
const one = (slug: SessionSlug, shot: keyof typeof SESSION_SHOTS): Priced => {
  const s = SESSIONS[slug];
  return { name: s.name, price: s.from, photos: s.includes.find((x) => /^\d+( or more)? (retouched|edited) photos$/.test(x)), event: s.cal?.split("/")[1] ?? "", shot };
};
function priced(k: QuoteSession): Priced {
  if (k === "digitals-and-portraits") return { name: BOTH.name, price: SESSIONS["studio-digitals"].from! + EXTRA_PRICE.editorial, photos: BOTH.photos, event: "digitals", shot: "Studio digitals" };
  if (k === "digitals-and-model-test") return { name: TEST_BOTH.name, price: SESSIONS["studio-digitals"].from! + EXTRA_PRICE.modeltest, photos: TEST_BOTH.photos, event: "digitals", shot: "Studio digitals" };
  const shot = ({ portraits: "Portraits", headshots: "Headshots", graduation: "Graduation", "studio-digitals": "Studio digitals", weddings: "Weddings" } as const)[k as string] ?? "Portraits";
  return one(k, shot as keyof typeof SESSION_SHOTS);
}

/** The photo a new paper starts with when the lead has none, and its wordmark's tone at the centre crop. */
// shortcut: tones read once with ffmpeg from public/work at the centre crop (2027-01-01); read them again if a shot changes.
const TONE: Record<string, "dark" | "light"> = {
  "/work/gilt/03.jpg": "light",
  "/work/fun-xyz/01.jpg": "light",
  "/work/graduation/01.jpg": "dark",
  "/work/sian/01.jpg": "dark",
  "/work/valgur/02.jpg": "dark",
  "/work/weddings/02.jpg": "light",
  "/work/channel-orange/01.jpg": "light",
};
export const shotOf = (k?: QuoteSession) => {
  const src = SESSION_SHOTS[k ? priced(k).shot : "Portraits"].src;
  return { src, tone: TONE[src] ?? "light" };
};

const cents = (n: number) => Math.round(n * 100) / 100;
const words = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]+/g, " ").trim() : "").slice(0, n + 1);

/** Lines as given, checked hard: money goes on them. Every amount over 0, text that fits the page whole, a total under the ceiling. */
export function checkLines(raw: unknown, most: number): InvoiceLine[] | { error: string } {
  if (!Array.isArray(raw) || !raw.length) return { error: "Give at least one line." };
  if (raw.length > most) return { error: `At most ${most} lines fit.` };
  const lines: InvoiceLine[] = [];
  for (const r of raw) {
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const desc = words(o.desc, 48),
      sub = words(o.sub, 60);
    const qty = o.qty === undefined ? 1 : o.qty,
      rate = o.rate;
    if (!desc) return { error: "Every line needs a description." };
    if (desc.length > 48) return { error: `"${desc.slice(0, 20)}..." is too long: 48 characters a line.` };
    if (sub.length > 60) return { error: "A line's second row fits 60 characters." };
    if (!(typeof qty === "number" && Number.isInteger(qty) && qty > 0 && qty <= 100)) return { error: "Quantity is a whole number from 1 to 100." };
    // Rounded first: 0.004 would be a $0 line.
    if (!(typeof rate === "number" && Number.isFinite(rate) && cents(rate) > 0)) return { error: "Every rate is over $0." };
    lines.push({ desc, qty, rate: cents(rate), ...(sub ? { sub } : {}) });
  }
  return underCeiling(lines);
}
export const underCeiling = (lines: InvoiceLine[]) =>
  subtotal(lines) > CEILING ? { error: `${usd(subtotal(lines))} is over the ${usd(CEILING)} a paper from here may come to. Make it on the desk.` } : lines;

/** `fromJulian`: every amount on the lines was typed by Julian in the chat. Lines are never priced from rates or by a model:
    weddings and other jobs by quote are his to price (Julian, 2027-01-01: rates have changed since his last wedding). */
export type QuoteAsk = { session?: unknown; photos?: unknown; extras?: unknown; lines?: unknown; fromJulian?: unknown };
/** The refusal when a price would have to come from anywhere but Julian. */
export const ASK_JULIAN = (what = "Those amounts") => `${what} are priced by Julian. Tell me the amounts.`;

/** The quote's lines: a session by its slug with the photos and extras asked, priced from the site, or lines given. */
export function quoteLines(a: QuoteAsk): InvoiceLine[] | { error: string } {
  if (a.lines !== undefined) {
    // A session by quote may name the lines' job (its photo on the page); a priced one may not, or its rate would be typed over.
    const byQuote = a.session !== undefined && (QUOTE_SESSIONS as readonly unknown[]).includes(a.session) && priced(a.session as QuoteSession).price === null;
    if ((a.session !== undefined && !byQuote) || a.photos !== undefined || a.extras !== undefined) return { error: "A session or lines, not both." };
    if (a.fromJulian !== true) return { error: ASK_JULIAN(byQuote ? `${priced(a.session as QuoteSession).name}` : undefined) };
    return checkLines(a.lines, QUOTE_LINES);
  }
  if (!(QUOTE_SESSIONS as readonly unknown[]).includes(a.session)) return { error: `Name the session: ${QUOTE_SESSIONS.join(", ")}. Or give lines.` };
  const p = priced(a.session as QuoteSession);
  if (p.price === null) return { error: ASK_JULIAN(p.name) };
  const has = photoCount(p.photos ? [p.photos] : []);
  const lines: InvoiceLine[] = [{ desc: p.name, qty: 1, rate: p.price, ...(p.photos ? { sub: p.photos.replace(/^(\d+) or more/, "$1+") } : {}) }];
  if (a.photos !== undefined) {
    const n = a.photos;
    if (!(typeof n === "number" && Number.isInteger(n) && n > 0)) return { error: "Photos is a whole number." };
    // Only a session that promises a count of retouched photos sells more of them.
    if (!has || !/retouched/.test(p.photos ?? "")) return { error: `${p.name} has no set count of retouched photos to add to.` };
    if (n < has) return { error: `${p.name} comes with ${has}. Give a number from ${has} up.` };
    if (n > has) lines.push({ desc: PHOTOS, sub: `${usd(EXTRA_PHOTO)} each`, qty: n - has, rate: EXTRA_PHOTO });
  }
  const extras = a.extras === undefined ? [] : a.extras;
  if (!Array.isArray(extras)) return { error: `Extras is a list: ${QUOTE_EXTRAS.join(", ")}.` };
  for (const x of new Set(extras)) {
    if (!(QUOTE_EXTRAS as readonly unknown[]).includes(x) || !offersOf(p.event).includes(x as ExtraKey))
      return { error: `${p.name} offers ${offersOf(p.event).filter((k) => (QUOTE_EXTRAS as readonly string[]).includes(k)).join(", ") || "no extras"}.` };
    lines.push({ desc: EXTRA_NAME.get(x as ExtraKey)!, qty: 1, rate: EXTRA_PRICE[x as ExtraKey] });
  }
  if (lines.length > QUOTE_LINES) return { error: `At most ${QUOTE_LINES} lines fit on a quote.` };
  return underCeiling(lines);
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** What books the date for a quote of one session at its site rate and the extras booking sells with it: the deposit the
    booking page charges for the same picks (`depositWith`). Travel and extra photos are not picked there, so they stay on the
    balance. Undefined for anything else (a wedding, a price of his own, a line the site does not sell). */
export function depositOfLines(lines: InvoiceLine[]): number | undefined {
  const costs = (l: InvoiceLine, usd: number | null) => usd !== null && cents(l.qty * l.rate) === usd;
  const sessions = QUOTE_SESSIONS.map((k) => ({ k, p: priced(k) }));
  const at = lines.findIndex((l) => sessions.some(({ p }) => same(p.name, l.desc) && costs(l, p.price)));
  if (at < 0) return undefined;
  const { k, p } = sessions.find(({ p }) => same(p.name, lines[at].desc))!;
  const extras: ExtraKey[] = k === "digitals-and-portraits" ? ["editorial"] : k === "digitals-and-model-test" ? ["modeltest"] : [];
  for (const l of lines.filter((_, i) => i !== at)) {
    if (/^travel\b/i.test(l.desc.trim()) || same(l.desc, PHOTOS)) continue;
    const x = offersOf(p.event).find((e) => [EXTRA_NAME.get(e) ?? "", extraName(p.event, e)].some((n) => same(n, l.desc)) && costs(l, EXTRA_PRICE[e]));
    // One of the two goes with digitals, never both.
    const pair = (e: ExtraKey) => (PAIRS as readonly string[]).includes(e);
    if (!x || extras.includes(x) || (pair(x) && extras.some(pair))) return undefined;
    extras.push(x);
  }
  return depositWith(p.event, extras.join(","));
}

/** The note under the total, in the page's three rows of 44, broken at spaces. Too long is refused, never cut. */
export function noteRows(v: unknown): [string, string, string] | { error: string } {
  if (v === undefined || v === null || v === "") return ["Thank you.", "", ""];
  if (typeof v !== "string") return { error: "The note is text." };
  const rows: string[] = [""];
  for (const w of v.replace(/\s+/g, " ").trim().split(" ")) {
    const last = rows.at(-1)!;
    if (`${last} ${w}`.trim().length <= 44) rows[rows.length - 1] = `${last} ${w}`.trim();
    else rows.push(w);
  }
  if (rows.length > 3 || rows.some((r) => r.length > 44)) return { error: "The note fits three short rows, about 130 characters." };
  return [rows[0], rows[1] ?? "", rows[2] ?? ""];
}
