/* Chrome on Windows compiles a GPU program the first time a kind of drawing shows, and the page stands still while it
   does (60 to 300ms each; the Mac does not). The bar's frost, the first gradients down the page and the first photo whose
   edges fall between pixels are such kinds, so a visitor's first scroll froze. They are drawn once here, at 1% and for half
   a second, while the opening cover is up on a first arrival. No cover (the home page, or the page opened from it): the
   first time nothing moves, so there is nothing to see stall. At load it stalled the hero's opening.
   The frost must match app/styles/navfx.css: another blur size is another program. */
const FROST = "blur(24px) saturate(1.8)";
const GRADIENT = "position:absolute;top:0;width:8px;height:8px;background:linear-gradient(rgb(0 0 0/.2),rgb(0 0 0/.1))";
/* A 16px grey photo. The scale is the point: it puts the edges between pixels, as the contact wall's photos have them. */
const PHOTO = `<img alt="" src="data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoQABAAD8D+JaQAA3AAAAAA" style="position:absolute;left:24px;top:0;width:8px;height:8px;max-width:none;transform:scale(0.9)">`;
let primed = false;

/** Runs `go` once half a second passes with nothing moving and no input. Returns the cancel. */
function whenStill(go: () => void) {
  const ac = new AbortController();
  let still = 0;
  for (const t of ["pointermove", "pointerdown", "wheel", "scroll", "keydown"])
    addEventListener(t, () => (still = 0), { passive: true, capture: true, signal: ac.signal });
  const id = setInterval(() => {
    const moving =
      document.hidden || // not drawn, so nothing would compile
      document.getAnimations().some((a) => a.playState === "running") ||
      [...document.querySelectorAll("video")].some((v) => !v.paused);
    still = moving ? 0 : still + 1;
    if (still < 3) return;
    stop();
    go();
  }, 250);
  const stop = () => (clearInterval(id), ac.abort());
  return stop;
}

/** Once per visit. `height` is the bar's: a smaller patch is blurred by a different program. Returns the cancel. */
export function primeGpu(height: number) {
  const ua = (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData; // Chromium only
  if (primed || ua?.platform !== "Windows") return () => {};
  let cancel = () => {};
  const draw = () => {
    primed = true;
    const box = document.createElement("div");
    box.ariaHidden = "true";
    box.style.cssText = "position:fixed;inset:0 0 auto;z-index:2147483647;pointer-events:none";
    // The opacity is on each strip: on the box it would cut them off from the page behind, and nothing is blurred.
    // At rest, and half way through its fade (the opacity() step in navfx-in is a program of its own).
    box.innerHTML = [FROST, `${FROST} opacity(.5)`]
      .map(
        (f) =>
          `<div style="position:relative;height:${height}px;opacity:.01;backdrop-filter:${f}"><i style="${GRADIENT}"></i><i style="${GRADIENT};left:12px;border-radius:2px"></i>${PHOTO}</div>`,
      )
      .join("");
    // Outside <body>, over the opening cover: that hides everything in <body> (splash.css), and hidden things are not drawn.
    document.documentElement.append(box);
    setTimeout(() => box.remove(), 500);
  };
  // The cover opens only after load, so this is always ahead of it.
  const start = () => {
    if (document.documentElement.dataset.coverHold === undefined) cancel = whenStill(draw);
    else draw();
  };
  if (document.readyState === "complete") start();
  else addEventListener("load", start, { once: true });
  return () => {
    removeEventListener("load", start);
    cancel();
  };
}
