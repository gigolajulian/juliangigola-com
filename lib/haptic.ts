/* ── a tiny haptic tick ───────────────────────────────────────────
 * Android and desktop Chrome have `navigator.vibrate`. iOS Safari does not, but from iOS 18 toggling an
 * `<input type="checkbox" switch>` by clicking its <label> plays the system haptic, in a home-screen app too.
 * The input and label are made once and kept out of reach: hidden from screen readers, out of the tab order,
 * never focused. Anywhere that has neither, `tick()` does nothing.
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
  label.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;clip-path:inset(50%)";
  label.append(input);
  document.body.append(label);
  return label;
}

/** One short tick: a vibration where there is one, else the iOS switch click. Never throws. */
export function tick() {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(10);
      return;
    }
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
