import { qflag } from "@/lib/flags/query";

/* The client-logo band and the footer phrase drift on the compositor instead of a script loop that wrote a transform
   every frame (impeccable audit 2026-12-15: 23 to 28% main thread at rest with the band on screen). Script runs only
   while a scroll push or a hover slowdown is still settling, and sets the animation's playbackRate.
   On since Julian saw the recording (2026-12-15, "turn it on by default"). Off switch: NEXT_PUBLIC_CSS_DRIFT=0 at build
   time; ?drift=0 shows the old script drift for the tab. */
// Without Web Animations (jsdom, very old browsers) the old script loop runs.
export const cssDrift = () =>
  process.env.NEXT_PUBLIC_CSS_DRIFT !== "0" && !qflag("drift", "0") && typeof Element !== "undefined" && "animate" in Element.prototype;

/** A loop that moves `el` left by `w` px at `speed` px/ms, forever. Its playbackRate scales the speed (0 holds it,
    below 0 runs it back). Starts far into its timeline, so running back never reaches the start and finishes. */
export function driftLoop(el: HTMLElement, w: number, speed: number) {
  const duration = w / speed;
  const a = el.animate([{ transform: "translate3d(0,0,0)" }, { transform: `translate3d(${-w}px,0,0)` }], {
    duration,
    iterations: Infinity,
  });
  a.currentTime = duration * 1e4;
  return a;
}
