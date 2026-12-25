/* The feel of a tap on the planner's wall (DESIGN.md, the Spring Tap exception): the photo sinks, springs past full size and
   settles, its neighbours get a nudge, and a photo that replaces another flips in on the same spring. Scale only, sampled
   from real springs, and nothing at all under reduced motion. */
export const calm = () => typeof Element.prototype.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;

const STEP = 16;
/** x: how far from rest it starts. v: the push it gets. z: how fast the bounce dies. f: bounces a second. */
const spring = (x: number, v: number, z: number, f: number, ms: number) => {
  const w = 2 * Math.PI * f;
  const d = w * Math.sqrt(1 - z * z);
  return Array.from({ length: Math.round(ms / STEP) + 1 }, (_, i) => {
    const t = (i * STEP) / 1000;
    return i * STEP >= ms ? 1 : 1 + Math.exp(-z * w * t) * (x * Math.cos(d * t) + ((v + z * w * x) / d) * Math.sin(d * t));
  });
};
const POP = spring(-0.06, 2.1, 0.34, 2.6, 720);
const DROP = spring(-0.06, 0.5, 0.5, 2.4, 520);
const COUNT = spring(-1, 0, 0.42, 2.8, 640);
const NUDGE = spring(0, -0.75, 0.42, 2.6, 560);
const DIP = Array.from({ length: 10 }, (_, i) => 1 - 0.11 * (1 - Math.cos((Math.PI * i) / 9)));
const FLIP = [...DIP, ...spring(-0.22, 1.2, 0.42, 2.3, 760)];

const play = (el: Element | null | undefined, scale: number[], delay = 0) =>
  el?.animate({ scale: scale.map(String) }, { duration: scale.length * STEP, delay });

/** A pick (or its undoing) lands: the photo pops, its number and tray copy follow, the wall around it gives a little. */
export function tap(el: HTMLElement, on: boolean, tray?: Element | null) {
  if (calm()) return;
  play(el, on ? POP : DROP);
  if (!on) return;
  play(el.querySelector(".num"), COUNT, 90);
  play(tray, COUNT, 160);
  const c = el.getBoundingClientRect();
  // read every place first, then move
  const near = [...(el.closest(".pf-wall")?.querySelectorAll<HTMLElement>("[data-i]") ?? [])].flatMap((t) => {
    const r = t.getBoundingClientRect();
    const far = Math.hypot(r.x + r.width / 2 - c.x - c.width / 2, r.y + r.height / 2 - c.y - c.height / 2) / c.width;
    return t !== el && r.width && far < 3.2 ? [[t, far] as const] : [];
  });
  for (const [t, far] of near)
    play(
      t,
      NUDGE.map((k) => 1 + (k - 1) / Math.max(1, far)),
      40 + far * 55,
    );
}

/** An answer pops before the next question takes its place. */
export const popAnswer = (el: Element) => play(el, POP);

const HOLD = 520; // grey this long before the first one flips
const GAP = 65; // then one after another
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The old photo's way out: it holds grey until its turn and until the new photo has loaded, then the tile flips.
 *  `leaves` is told when a tap no longer keeps the old photo. */
export async function flip(tile: HTMLElement, turn: number, signal: AbortSignal, leaves: () => void) {
  const img = tile.querySelector<HTMLImageElement>("img");
  await Promise.all([wait(HOLD + turn * GAP), Promise.race([img?.decode?.().catch(() => {}), wait(4000)])]);
  if (signal.aborted) return;
  const old = tile.querySelector(".old");
  if (calm()) {
    leaves();
    await old?.animate?.({ opacity: [1, 0] }, { duration: 300, fill: "forwards" }).finished.catch(() => {});
    return;
  }
  const run = play(tile, FLIP);
  signal.addEventListener("abort", () => run?.cancel());
  await wait(140); // the bottom of the dip
  if (signal.aborted) return;
  leaves();
  await old?.animate({ opacity: [1, 0] }, { duration: 200, fill: "forwards" }).finished.catch(() => {});
}
