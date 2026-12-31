import * as React from "react";
import { beaconOff } from "@/lib/analytics/track";
import { ABANDON_URL, type AbandonBody } from "@/lib/booking/abandon";
import { sourceField } from "@/lib/analytics/source";
import { bookingSource } from "@/lib/leads/source";
import { looksLikeEmail } from "@/lib/utils";
import { e164, type Step } from "@/components/booking/picker/parts";

/* ── "If you leave before paying, I keep your email" ───────────────
 * On a paid session's "Your details" step (`step === "form"`), once a valid email is typed, leaving the page (pagehide,
 * the tab going hidden, or the picker unmounting for a route change) sends one beacon to /api/book/abandon
 * (`lib/booking/abandon.ts`). Once per address per picker. Never from the deposit step or after booking: `on` is false
 * there. Where the analytics beacon is off (a frame, an automated browser, Do Not Track, Global Privacy Control) this
 * sends nothing either. The form's text is read from the picker's `typed` ref at the moment of leaving.
 * ─────────────────────────────────────────────────────────────── */

/** Sends the beacon: `sendBeacon` survives the page going away, `fetch` with `keepalive` where it is missing or refuses. Never throws. */
export function sendAbandon(body: AbandonBody) {
  const data = JSON.stringify(body);
  try {
    if (navigator.sendBeacon?.(ABANDON_URL, data)) return;
    void fetch(ABANDON_URL, { method: "POST", headers: { "content-type": "application/json" }, body: data, keepalive: true }).catch(() => {});
  } catch {
    // Leaving the page: nothing to tell anyone.
  }
}

type Latest = { on: boolean; slug: string; slot?: string; extras?: string };

/** `on`: this is a paid session's own details step (not a reschedule, a mini or the call). */
export function useAbandon(on: boolean, slug: string, slot: string | undefined, typed: React.RefObject<Record<string, string>>, extras?: string) {
  const latest = React.useRef<Latest>({ on, slug, slot, extras });
  const sent = React.useRef(new Set<string>());
  const alive = React.useRef(false);
  React.useEffect(() => {
    latest.current = { on, slug, slot, extras };
  });
  React.useEffect(() => {
    alive.current = true;
    const leave = () => {
      const l = latest.current;
      // Read now, not at render: the form's text is kept without drawing again (`keep`).
      const form = typed.current ?? {};
      const email = (form.email ?? "").trim();
      if (!l.on || !looksLikeEmail(email) || sent.current.has(email.toLowerCase()) || beaconOff()) return;
      sent.current.add(email.toLowerCase());
      const phone = e164(form.phone ?? "");
      const source = bookingSource(sourceField());
      sendAbandon({
        slug: l.slug,
        email,
        ...(form.name?.trim() ? { name: form.name.trim() } : {}),
        ...(phone ? { phone } : {}),
        ...(l.slot ? { slot: l.slot } : {}),
        ...(l.extras ? { extras: l.extras } : {}),
        ...(source ? { source } : {}),
      });
    };
    const hidden = () => document.visibilityState === "hidden" && leave();
    addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
      alive.current = false;
      // Unmounted for a route change; a dev remount (strict mode) is alive again by the time this runs.
      setTimeout(() => alive.current || leave(), 0);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- mounted once: it reads `latest` and the `typed` ref when it fires
  }, []);
}

/** The picker's step as this hook wants it: on the form of a paid, stepper-skinned, first-hand booking. */
export const abandonOn = (step: Step, paid: boolean, skin: boolean, onPicked: boolean, full: boolean) =>
  step === "form" && paid && skin && !onPicked && !full;
