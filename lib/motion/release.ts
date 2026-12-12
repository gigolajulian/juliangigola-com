import { projectThrow } from "@/lib/motion/throw";

/** Finger speed, px per ms, above which a lift pages in its own direction. */
export const FLING = 0.5;

/**
 * Where a sideways swipe lands when the finger lifts: -1 the frame before, 1 the next, 0 back to this one.
 * `dx` the drag in px (negative is leftwards, towards the next), `vx` the finger speed in px per ms, `w` one
 * frame's width. The throw is projected with iOS's deceleration and commits once it would pass half a frame,
 * so a slow drag past the middle pages. A flick faster than `FLING` pages its own way however wide the frame (a
 * desktop frame is 1400px: no throw projects past half of it). Never more than one frame, never past an end.
 */
export function releaseStep(dx: number, vx: number, w: number, canPrev: boolean, canNext: boolean): -1 | 0 | 1 {
  // A fling against the drag lands on the nearest frame that way: this one.
  if (Math.abs(vx) > FLING && dx * vx < 0) return 0;
  const end = Math.abs(vx) > FLING ? Math.sign(vx) * w : projectThrow(dx, vx);
  if (end < -w / 2 && canNext) return 1;
  if (end > w / 2 && canPrev) return -1;
  return 0;
}
