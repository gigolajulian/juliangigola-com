/* Phones and tablets get the desktop's motion, item by item. The engine calls this at start: html[data-tp] for touch-parity.css. */

export function touchParity() {
  const html = document.documentElement;
  html.setAttribute("data-tp", "");
  // trial: the hero name block's two ways through Safari's bar collapse (hero.css)
  const fade = new URLSearchParams(location.search).get("herofade");
  if (fade === "a" || fade === "b") html.setAttribute("data-herofade", fade);
  // iOS Safari only shows :active on a page with a touchstart listener
  const noop = () => {};
  addEventListener("touchstart", noop, { passive: true });
  return () => {
    html.removeAttribute("data-tp");
    html.removeAttribute("data-herofade");
    removeEventListener("touchstart", noop);
  };
}
