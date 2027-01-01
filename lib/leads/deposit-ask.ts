/* ── a deposit he asks for ─────────────────────────────────────────
 * A custom deposit on a quoted job (Julian, 2026-12-31, from the mock
 * "Custom deposits"): an amount, what it is for and what it covers, kept on
 * the lead (`Lead.asks`). The client pays it at /pay/<token>, which opens a
 * Stripe Checkout; the webhook marks it paid by the ask's id, never by the
 * payer's address (`lib/leads/sync/ask-paid.ts`). Pure: no store, no Stripe.
 * ─────────────────────────────────────────────────────────────── */

import { mailable } from "@/lib/leads/lead-crm";

export type DepositAsk = {
  /** 16 hex: the secret half of the pay link. */
  id: string;
  at: string;
  /** Dollars. */
  amount: number;
  /** What it is for, as Stripe and the mail say it: "Deposit to hold Feb 14". */
  for: string;
  /** What it covers, a few short lines from the quote. */
  covers: string[];
  /** The quote it belongs to, by number. */
  quote?: string;
  /** Due after the shoot, in dollars, when a quote stands behind it. */
  rest?: number;
  /** The last day it can be paid, YYYY-MM-DD, Pacific. */
  until: string;
  /** When hello@ mailed the link, seen by the Gmail sync: a sent mail whose subject is `for` (`applyLeadEvent`). */
  sentAt?: string;
  paidAt?: string;
  /** The Stripe payment that paid it. */
  ref?: string;
  /** Every Stripe payment on it, the first one too (a link can be paid twice). */
  refs?: string[];
  /** What Stripe took, in dollars, every payment on it added up. */
  got?: number;
  /** Refunded so far, in dollars, part refunds added up. */
  refunded?: number;
  /** Times taken back and opened again: a fresh Checkout session each time (the idempotency key). */
  opened?: number;
  canceledAt?: string;
};

export type AskState = "Waiting" | "Paid" | "Expired" | "Canceled";

/** Days a link stays open. */
export const OPEN_DAYS = 7;
export const MAX_COVERS = 4;
const SITE = "https://juliangigola.com";

export const askState = (a: Pick<DepositAsk, "paidAt" | "canceledAt" | "until">, today: string): AskState =>
  a.paidAt ? "Paid" : a.canceledAt ? "Canceled" : a.until < today ? "Expired" : "Waiting";

/** The pay link's token: the lead's id and the ask's, so the page finds both without a lookup table. */
export const payToken = (lead: string, ask: string) => `${lead}.${ask}`;
export const payUrl = (lead: string, ask: string) => `${SITE}/pay/${payToken(lead, ask)}`;
export function readToken(token: string): { lead: string; ask: string } | null {
  const m = /^([A-Za-z0-9_-]{8,128})\.([0-9a-f]{16})$/.exec(token);
  return m ? { lead: m[1]!, ask: m[2]! } : null;
}

export const newAskId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

/** YYYY-MM-DD `days` after `today`. */
export function addDays(today: string, days: number) {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** What the desk posts, checked: the error the sheet shows, or the ask's own fields. */
export function cleanAsk(given: unknown): { error: string } | Pick<DepositAsk, "amount" | "for" | "covers" | "quote" | "rest"> {
  const g = (given ?? {}) as Record<string, unknown>;
  const amount = typeof g.amount === "number" ? Math.round(g.amount * 100) / 100 : NaN;
  // Stripe's floor is 50 cents; a ceiling keeps a typo from asking for $43,750.
  if (!(amount >= 1 && amount <= 50_000)) return { error: "Amount between $1 and $50,000." };
  const what = line(g.for, 120);
  if (!what) return { error: "Say what it's for." };
  const covers = (Array.isArray(g.covers) ? g.covers : []).map((c) => line(c, 80)).filter(Boolean).slice(0, MAX_COVERS);
  const quote = line(g.quote, 12) || undefined;
  const rest = typeof g.rest === "number" && g.rest > 0 && g.rest < 1e7 ? Math.round(g.rest * 100) / 100 : undefined;
  return { amount, for: what, covers, ...(quote ? { quote } : {}), ...(rest ? { rest } : {}) };
}

const slotOf = (now: number) => Math.floor(now / 1_800_000);

/** One Checkout session per half hour per ask: a mail scanner opening the link, or a reload, makes no new one. */
export const checkoutKey = (a: Pick<DepositAsk, "id" | "amount" | "opened">, now = Date.now()) => `ask-${a.id}-${a.opened ?? 0}-${a.amount}-${slotOf(now)}`;

/** Stripe's lines: one item of the amount, named for what it is for, its covers as the description. */
export function checkoutForm(a: DepositAsk, lead: string, email: string | undefined, back: string, now = Date.now()): Record<string, string> {
  return {
    mode: "payment",
    // Closes 30 to 60 minutes out, from the same half hour as the key, so a taken-back or paid link leaves no tab payable for a day.
    expires_at: String((slotOf(now) + 2) * 1800),
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(Math.round(a.amount * 100)),
    "line_items[0][price_data][product_data][name]": a.for,
    ...(a.covers.length ? { "line_items[0][price_data][product_data][description]": a.covers.join(" · ") } : {}),
    success_url: `${back}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
    "metadata[ask]": a.id,
    "metadata[lead]": lead,
    // On the payment too: the webhook hears payment_intent.succeeded.
    "payment_intent_data[metadata][ask]": a.id,
    "payment_intent_data[metadata][lead]": lead,
    "payment_intent_data[description]": a.for,
    // An Instagram or phone lead ("ig:@x", "tel:…") has no address Stripe would take.
    ...(email && mailable(email) ? { customer_email: email } : {}),
  };
}
