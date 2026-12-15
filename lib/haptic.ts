/* ── a tiny haptic tick ───────────────────────────────────────────
 * Android and desktop Chrome have `navigator.vibrate`. iOS Safari does not, but from iOS 18 toggling an
 * `<input type="checkbox" switch>` by clicking its <label> plays the system haptic, in a home-screen app too.
 * The input and label are made once and kept out of reach: hidden from screen readers, out of the tab order,
 * never focused. Anywhere that has neither, `tick()` does nothing.
 * iOS plays the switch haptic only for a click made inside a user-activation event, so a timer is too late:
 * `primeHaptic()` makes the label before any touch, and `switchTick()` is for gesture handlers.
 * ─────────────────────────────────────────────────────────────── */

import { localGet, localSet } from "@/lib/storage";

let label: HTMLLabelElement | null = null;

/** The hidden switch's label, made on first use. Not display:none, which can stop the haptic. */
function switchLabel() {
  if (label?.isConnected) return label;
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  label = document.createElement("label");
  label.setAttribute("aria-hidden", "true");
  // Real size and no clip-path or overflow clip: WebKit may skip the haptic for a control it counts as not rendered.
  label.style.cssText = "position:fixed;left:0;top:0;width:24px;height:24px;opacity:0;pointer-events:none";
  label.append(input);
  document.body.append(label);
  return label;
}

export const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

/** Make the hidden switch now, before any touch, where there is no vibrate. Safe to call again. */
export function primeHaptic() {
  try {
    if (typeof document !== "undefined" && !canVibrate()) switchLabel();
  } catch {
    /* no haptics here */
  }
}

/** Only the iOS switch click, for a touch or pointer handler. Never throws. */
export function switchTick() {
  try {
    if (typeof document === "undefined") return;
    const l = switchLabel();
    l.click();
    // a label click can focus its control; the tick must never take focus from the page
    const input = l.querySelector("input");
    if (input && document.activeElement === input) input.blur();
  } catch {
    /* no haptics here */
  }
}

/** One short tick: a vibration where there is one, else the iOS switch click. Never throws. */
export function tick() {
  try {
    if (canVibrate()) {
      navigator.vibrate(10);
      return;
    }
    switchTick();
  } catch {
    /* no haptics here */
  }
}

/* ── which tick the peek plays on iOS, for testing on a phone ──
 * 1 on touch-down, 2 on lift after the peek opened, 3 both. `?haptic=1|2|3` sets it and is kept. Default 2: 1 and 3 tick on every touch-down, scrolls included. */
export type HapticVariant = 1 | 2 | 3;
const VARIANT_KEY = "jg-haptic";
const parse = (s: string | null): HapticVariant | null => (s === "1" || s === "2" || s === "3" ? (Number(s) as HapticVariant) : null);

export function setHapticVariant(n: HapticVariant) {
  localSet(VARIANT_KEY, String(n));
}

export function hapticVariant(): HapticVariant {
  try {
    const q = parse(new URLSearchParams(location.search).get("haptic"));
    if (q) {
      setHapticVariant(q);
      return q;
    }
  } catch {
    /* no location */
  }
  return parse(localGet(VARIANT_KEY)) ?? 2;
}
