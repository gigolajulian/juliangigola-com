/* ── making a deposit ask: one place for the desk, Claude's token and the connector ──
 * quoteOf: the quote an ask comes from. askFrom: a new ask from what was asked (an amount, or a share of the quote), with the
 * same defaults the desk's form shows. askMail: the Gmail draft's words. Pure.
 * ─────────────────────────────────────────────────────────────── */
import { addDays, askState, cleanAsk, newAskId, OPEN_DAYS, type DepositAsk } from "@/lib/leads/deposit-ask";
import { subtotal, usd } from "@/lib/leads/invoice";
import { TZ } from "@/lib/time-zone";
import type { Lead } from "@/lib/leads/leads";

const cents = (n: number) => Math.round(n * 100) / 100;
/** Open links one lead may have at once. */
const MAX_OPEN = 3;
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }).format(new Date(iso));
const untilLabel = (ymd: string) => dayLabel(`${ymd}T12:00:00`);

/** The quote the ask comes from: the newest one not replaced, its total and number. */
export function quoteOf(lead: Pick<Lead, "quotes" | "quote">) {
  const q = [...(lead.quotes ?? [])].reverse().find((x) => !x.replacedBy && !x.canceledAt);
  return q ? { no: q.no, total: subtotal(q.lines), covers: q.lines.map((l) => l.desc).filter(Boolean).slice(0, 3) } : lead.quote ? { no: undefined, total: lead.quote, covers: [] } : null;
}

/** What the desk's form starts with: "Deposit to hold Feb 14", or "your date" with no shoot day. */
export const defaultFor = (lead: Pick<Lead, "shootOn">) => (lead.shootOn ? `Deposit to hold ${dayLabel(`${lead.shootOn.slice(0, 10)}T12:00:00`)}` : "Deposit to hold your date");

export type AskInput = { amount?: unknown; share?: unknown; for?: unknown; covers?: unknown };

/**
 * A new ask on the lead, or why not. `amount` in dollars, or `share` of the open quote (0.5 is half; the default with a quote).
 * The server does the sum, so a model never does. An open ask of the same amount comes back as it is (`again`), so a retried
 * call makes no second payable link.
 */
export function askFrom(lead: Lead, given: AskInput, today: string, now = new Date()): { error: string } | { ask: DepositAsk; again: boolean } {
  const q = quoteOf(lead);
  const num = (x: unknown) => (x === undefined || x === null ? undefined : typeof x === "number" ? x : NaN);
  const share = num(given.share);
  const asked = num(given.amount);
  if (share !== undefined && asked !== undefined) return { error: "An amount or a share, not both." };
  if (share !== undefined && !(share > 0 && share <= 1)) return { error: "Share between 0 and 1." };
  if (asked === undefined && !q) return { error: "No quote on this lead. Say the amount." };
  const amount = cents(asked ?? q!.total * (share ?? 0.5));
  // A typo like 4375 for 437.5 would make a live link: never more than the quote.
  if (q && amount > q.total) return { error: `More than the quote (${usd(q.total)}).` };
  const clean = cleanAsk({
    amount,
    for: given.for ?? defaultFor(lead),
    covers: Array.isArray(given.covers) ? given.covers : (q?.covers ?? []),
    quote: q?.no,
    rest: q && amount < q.total ? cents(q.total - amount) : undefined,
  });
  if ("error" in clean) return clean;
  const waiting = (lead.asks ?? []).filter((a) => askState(a, today) === "Waiting");
  const same = waiting.find((a) => a.amount === clean.amount && a.quote === clean.quote && a.rest === clean.rest && a.for === clean.for);
  if (same) return { ask: same, again: true };
  if (waiting.length >= MAX_OPEN) return { error: `${MAX_OPEN} links are open on this lead. Take one back on the desk first.` };
  return { ask: { id: newAskId(), at: now.toISOString(), until: addDays(today, OPEN_DAYS), ...clean }, again: false };
}

/** The Gmail draft's words, in his voice; his signature is added by the draft route. */
export function askMail(lead: Pick<Lead, "name">, a: DepositAsk, url: string) {
  const first = lead.name.split(/\s+/)[0] || lead.name;
  return [
    `Hi ${first},`,
    "",
    `Here's the link to pay the ${/^deposit\b/i.test(a.for) ? "d" + a.for.slice(1) : a.for}.`,
    ...(a.covers.length ? ["", "What it covers:", ...a.covers.map((c) => `- ${c}`)] : []),
    "",
    `Deposit today: ${usd(a.amount)}`,
    ...(a.rest ? [`Due after the shoot: ${usd(a.rest)}`] : []),
    "",
    `Pay the deposit: ${url}`,
    "",
    `The link is open until ${untilLabel(a.until)}. Card, Apple Pay or Google Pay, through Stripe.`,
  ].join("\n");
}
