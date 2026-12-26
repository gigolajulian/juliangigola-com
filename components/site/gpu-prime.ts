/* Chrome on Windows compiles a GPU program the first time a kind of drawing shows, and the page stands still while it
   does (100 to 300ms each; the Mac does not). The bar's frost and the first gradients down the page are three such kinds, so a
   visitor's first scroll froze. They are drawn once here, at 1% and for half a second, while the opening
   cover is up on a first arrival. No cover (the home page), no primer: there it would stall the hero's opening instead.
   The frost must match app/styles/navfx.css: another blur size is another program. */
const FROST = "blur(24px) saturate(1.8)";
const GRADIENT = "position:absolute;top:0;width:8px;height:8px;background:linear-gradient(rgb(0 0 0/.2),rgb(0 0 0/.1))";
let primed = false;

/** Once per visit. `height` is the bar's: a smaller patch is blurred by a different program. Returns the cancel. */
export function primeGpu(height: number) {
  const ua = (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData; // Chromium only
  if (primed || ua?.platform !== "Windows") return () => {};
  let t = 0;
  const draw = () => {
    if (document.documentElement.dataset.coverHold === undefined) return;
    primed = true;
    const box = document.createElement("div");
    box.ariaHidden = "true";
    box.style.cssText = "position:fixed;inset:0 0 auto;z-index:2147483647;pointer-events:none";
    // The opacity is on each strip: on the box it would cut them off from the page behind, and nothing is blurred.
    // At rest, and half way through its fade (the opacity() step in navfx-in is a program of its own).
    box.innerHTML = [FROST, `${FROST} opacity(.5)`]
      .map(
        (f) =>
          `<div style="position:relative;height:${height}px;opacity:.01;backdrop-filter:${f}"><i style="${GRADIENT}"></i><i style="${GRADIENT};left:12px;border-radius:2px"></i></div>`,
      )
      .join("");
    // Outside <body>, over the opening cover: that hides everything in <body> (splash.css), and hidden things are not drawn.
    document.documentElement.append(box);
    setTimeout(() => box.remove(), 500);
  };
  const soon = () => (t = window.setTimeout(draw, 300));
  if (document.readyState === "complete") soon();
  else addEventListener("load", soon, { once: true });
  return () => {
    removeEventListener("load", soon);
    clearTimeout(t);
  };
}
