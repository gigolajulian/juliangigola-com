/* ── a tiny haptic tick ───────────────────────────────────────────
 * Android and desktop Chrome have `navigator.vibrate`. iOS Safari does not, but from iOS 18 toggling an
 * `<input type="checkbox" switch>` by clicking its <label> plays the system haptic, in a home-screen app too.
 * The input and label are made once and kept out of reach: hidden from screen readers, out of the tab order,
 * never focused. Anywhere that has neither, `tick()` does nothing.
 * iOS plays the switch haptic only for a click made inside a user-activation event, so a timer is too late:
 * `primeHaptic()` makes the label before any touch, and `switchTick()` is for gesture handlers.
 * ─────────────────────────────────────────────────────────────── */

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

/** What this phone can do, for the Setup readout. */
export type HapticEnv = { vibrate: boolean; ios: string | null; switchSupported: boolean; activation: boolean };
/** What one `switchTick()` did: the label was in the page, its click was sent, and the switch's checked state changed (the click reached it). */
export type SwitchResult = HapticEnv & { label: boolean; clicked: boolean; checkedFlipped: boolean };

/** "18.2" from an iPhone or iPad user agent; null elsewhere, and for an iPad that sends a Mac user agent. */
export function iosVersion(ua: string): string | null {
  const m = /(?:iPhone|iPad|iPod).*? OS (\d+)(?:[_.](\d+))?/.exec(ua);
  return m ? `${m[1]}.${m[2] ?? "0"}` : null;
}

export function hapticEnv(): HapticEnv {
  const env: HapticEnv = { vibrate: false, ios: null, switchSupported: false, activation: false };
  try {
    env.vibrate = "vibrate" in navigator;
    env.ios = iosVersion(navigator.userAgent ?? "");
    env.switchSupported = typeof HTMLInputElement !== "undefined" && "switch" in HTMLInputElement.prototype;
    env.activation = navigator.userActivation?.isActive === true;
  } catch {
    /* keep what was read */
  }
  return env;
}

/** Make the hidden switch now, before any touch, where there is no vibrate. Safe to call again. */
export function primeHaptic() {
  try {
    if (typeof document !== "undefined" && !canVibrate()) {
      switchLabel();
    }
  } catch {
    /* no haptics here */
  }
}

/** Only the iOS switch click, for a touch or pointer handler. Never throws; the result says how far it got. */
export function switchTick(): SwitchResult {
  const r: SwitchResult = { ...hapticEnv(), label: false, clicked: false, checkedFlipped: false };
  try {
    if (typeof document === "undefined") return r;
    const l = switchLabel();
    const input = l.querySelector("input");
    r.label = l.isConnected;
    const before = input?.checked;
    l.click();
    r.clicked = true;
    r.checkedFlipped = !!input && input.checked !== before;
    // a label click can focus its control; the tick must never take focus from the page
    if (input && document.activeElement === input) input.blur();
  } catch {
    /* no haptics here */
  }
  return r;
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
