/* ── Turnstile (Cloudflare's bot check) ──────────────────────────────
 * Julian's option 2 (2026-12-02): on the contact form, the free call and
 * a gallery's password gate (that one per gallery, its Bot check switch).
 * A normal visitor never sees it: the widget runs unseen while the button
 * sends. A visitor Cloudflare flags gets a panel out of the button with
 * the box in it (components/turnstile.tsx).
 *
 * On for every visitor since Julian's "turn it on for all" after the Mac
 * pass (2026-12-03): on the live site the contact form and the free call
 * refuse a post with no token (`stops`). ?turnstile=0 turns the widget off
 * in one browser for testing; the server still asks for the token.
 * ─────────────────────────────────────────────────────────────────── */

import { outbound } from "@/lib/net";

/** The form field (and JSON key) the token rides in. */
export const TURNSTILE_FIELD = "turnstile";

/** The real widget, "juliangigola.com forms" (Managed). The site key is public; its secret is the TURNSTILE_SECRET env secret. */
export const SITEKEY = "0x4AAAAAAGcb0wwRX7IjYRqk";

/** The live site's own hosts: the real widget runs there and only there. */
export const isLiveHost = (host?: string | null) => !!host && /^(www\.)?juliangigola\.com$/.test(host.split(":")[0]);

/** The secret a request is checked with, picked by the host it arrived on, never by anything the client sends: the real
 *  one on the live site once it is set, else Cloudflare's always-pass test secret (localhost, previews, before the deploy). */
export const secretFor = (env: { TURNSTILE_SECRET?: string }, host?: string | null) =>
  isLiveHost(host) ? env.TURNSTILE_SECRET : undefined;

// Cloudflare's published test keys (developers.cloudflare.com/turnstile/troubleshooting/testing), not secrets: off the
// live site only (components/turnstile.tsx), where the real widget's hostnames do not reach.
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

/** Whether a form stops: a refused token always; no token at all on the live site (`secret` set), since a bot simply leaves it
 *  out. Off the live site a missing token passes (tests, localhost). Siteverify down still lets it through (`refused`). */
export const stops = (v: Verdict, secret?: string) => refused(v) || (v === "none" && !!secret);

/** Only a token Cloudflare refused stops a form. Siteverify unreachable lets it through: a lead or a booking lost to an
 *  outage costs more than one bot, and the honeypot and rate limits still stand. */
export const refused = (v: Verdict) => v === "bad";
