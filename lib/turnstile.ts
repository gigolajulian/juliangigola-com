/* ── Turnstile (Cloudflare's bot check) ──────────────────────────────
 * Julian's option 2 (2026-12-02): on the contact form, the free call and
 * a gallery's password gate, behind ?turnstile=1 while it is looked at.
 * A normal visitor never sees it: the widget runs unseen while the button
 * sends. A visitor Cloudflare flags gets a panel out of the button with
 * the box in it (components/turnstile.tsx).
 *
 * The server checks a token only when one is sent, so with the flag off
 * nothing changes and nothing is protected yet. Enforcing it waits on the
 * real widget, a Cloudflare account change that needs Julian's own word.
 * ─────────────────────────────────────────────────────────────────── */

import { outbound } from "@/lib/net";

/** The form field (and JSON key) the token rides in. */
export const TURNSTILE_FIELD = "turnstile";

// shortcut: Cloudflare's published test keys (developers.cloudflare.com/turnstile/troubleshooting/testing), not secrets.
// Swap for the real sitekey and a TURNSTILE_SECRET env secret once Julian's widget exists.
export const TEST_SITEKEY = {
  /** Always passes, unseen. */
  pass: "1x00000000000000000000AA",
  /** Always asks for the box: the flagged path. */
  flagged: "3x00000000000000000000FF",
} as const;
const TEST_SECRET = "1x0000000000000000000000000000000AA";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** "none": no token sent. "ok": Cloudflare passed it. "bad": refused, expired or reused. "down": siteverify could not be asked. */
export type Verdict = "none" | "ok" | "bad" | "down";

export async function verifyTurnstile(token: unknown, ip?: string | null, secret?: string): Promise<Verdict> {
  if (token === undefined || token === null || token === "") return "none";
  if (typeof token !== "string" || token.length > 2048) return "bad";
  try {
    const body = new URLSearchParams({ secret: secret || TEST_SECRET, response: token });
    if (ip) body.set("remoteip", ip);
    const r = await outbound(SITEVERIFY, { method: "POST", body, timeoutMs: 5000 });
    if (!r.ok) return "down";
    const out = (await r.json()) as { success?: boolean };
    return out.success ? "ok" : "bad";
  } catch {
    return "down";
  }
}

/** Only a token Cloudflare refused stops a form. Siteverify unreachable lets it through: a lead or a booking lost to an
 *  outage costs more than one bot, and the honeypot and rate limits still stand. */
export const refused = (v: Verdict) => v === "bad";
