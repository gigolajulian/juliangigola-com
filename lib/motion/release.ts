import { FLICK, projectThrow } from "@/lib/motion/throw";

/**
 * Where a sideways swipe lands when the finger lifts: -1 the frame before, 1 the next, 0 back to this one.
 * `dx` the strip's offset in px (negative is leftwards, towards the next), `vx` the finger speed in px per ms, `w`
 * one frame's width. A flick (faster than `FLICK`) with the drag, or from rest, pages its own way however wide the
 * frame (a desktop frame is 1400px: no throw projects past half of it). Anything else is projected with iOS's
 * deceleration and pages once it would pass half a frame, so a flick back against the drag usually lands home and
 * a hand that caught the strip mid-settle can still throw it on. Never more than one frame, never past an end.
 */
export function releaseStep(dx: number, vx: number, w: number, canPrev: boolean, canNext: boolean): -1 | 0 | 1 {
  const end = Math.abs(vx) > FLICK && dx * vx >= 0 ? Math.sign(vx) * w : projectThrow(dx, vx);
  if (end < -w / 2 && canNext) return 1;
  if (end > w / 2 && canPrev) return -1;
  return 0;
}
