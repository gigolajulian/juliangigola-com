"use client";

import * as React from "react";

const EASE = "cubic-bezier(.22,1,.36,1)";
export const calm = () => typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const far = (dx: number, w: number) => Math.abs(dx) > Math.min(120, w * 0.32);

/** Drags one row or card sideways under a finger: right is Tomorrow, left is Done, as on the desk's other rows. A short drag goes
    back, a flick goes through. `go` says whether it left. It never sends anything. `--d` is how far it is, `data-go` that letting
    go now goes through. `gone`: it left, and Undo brings it back to its place. */
export function useSwipeOff<T extends HTMLElement>(on: boolean, go: (side: 1 | -1) => boolean, tilt = 0, gone = false) {
  const ref = React.useRef<T>(null);
  const fn = React.useRef(go);
  React.useLayoutEffect(() => void (fn.current = go));
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (gone || !el) return;
    el.style.transform = "";
    delete el.dataset.side;
  }, [gone]);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    let id: number | null = null;
    let moved = false;
    let [x0, y0, dx, lx, lt, v] = [0, 0, 0, 0, 0, 0];
    const at = (x: number) => `translateX(${x}px) rotate(${calm() ? 0 : x * tilt}deg)`;
    const move = (x: number) => {
      el.style.setProperty("--d", String(x));
      el.style.transform = x ? at(x) : "";
      el.dataset.side = x > 0 ? "later" : x < 0 ? "done" : "";
      el.toggleAttribute("data-go", far(x, el.clientWidth));
    };
    const home = () => {
      if (!calm() && el.animate) el.animate([{ transform: at(dx) }, { transform: "none" }], { duration: 220, easing: EASE });
      move(0);
    };
    const down = (e: PointerEvent) => {
      // The left edge is the way back.
      if (e.pointerType === "mouse" || !e.isPrimary || e.clientX < 24 || (e.target as Element).closest("textarea")) return;
      id = e.pointerId;
      moved = false;
      [x0, y0, lx, lt, dx, v] = [e.clientX, e.clientY, e.clientX, e.timeStamp, 0, 0];
    };
    const drag = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      dx = e.clientX - x0;
      const dy = e.clientY - y0;
      if (!moved) {
        if (Math.hypot(dx, dy) < 8) return;
        if (Math.abs(dy) >= Math.abs(dx)) return void (id = null);
        moved = true;
        el.setPointerCapture?.(id);
      }
      const t = e.timeStamp - lt;
      if (t > 0) {
        v = v * 0.4 + ((e.clientX - lx) / t) * 0.6;
        [lx, lt] = [e.clientX, e.timeStamp];
      }
      move(dx);
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      if (!moved) return;
      setTimeout(() => (moved = false), 50);
      const through = e.type === "pointerup" && v * dx > -0.05 * Math.abs(dx) && (far(dx, el.clientWidth) || (Math.abs(v) > 0.5 && Math.abs(dx) > 28));
      if (!through || !fn.current(dx > 0 ? 1 : -1)) home();
    };
    // The press that ends a drag is not a tap.
    const click = (e: MouseEvent) => {
      if (!moved) return;
      moved = false;
      e.stopPropagation();
      e.preventDefault();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", drag);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("click", click, true);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", drag);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      el.removeEventListener("click", click, true);
      move(0);
    };
  }, [on, tilt]);
  return ref;
}
