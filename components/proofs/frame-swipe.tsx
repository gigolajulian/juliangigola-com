"use client";

import * as React from "react";
import { rubberband } from "@/lib/motion/rubberband";
import { dampingFor } from "@/lib/motion/throw";
import { frameDt, launchSpeed, springSettled, stepSpring } from "@/lib/motion/spring";
import { releaseStep } from "@/lib/motion/release";

/* ── the client galleries' swipe (`?proofswipe=1`) ─────────────────
 * The frame before, this one and the next sit side by side on one strip. The strip follows the finger; past the
 * first or last frame it rubber-bands. On lift the throw is projected (lib/motion/release.ts): a page commits the
 * step at once and the strip springs the rest of the way with the finger's speed, so a hand put down mid-settle
 * catches it where it is. Down lets go of the viewer: the frame shrinks with the distance and the room fades, and a
 * lift past a fifth of the height (or a flick) closes it. Arrows and keys spring the same strip.
 * `zoom` (the proofs' viewer, off with `?gallerynine=0`): a tap on the photo looks closer where it landed, a drag then moves the
 * photo instead of the strip, and another tap, a step or Close puts it back.
 * Reduced motion: nothing tracks the finger; a swipe steps with a plain fade.
 * ─────────────────────────────────────────────────────────────── */

export type Slide = { key: string; node: React.ReactNode };
/** What the arrows and Close call: they spring the same strip and fade the same room. */
export type SwipeApi = { go: (d: 1 | -1) => void; close: () => void };

const GAP = 24;
/** Before this many px the gesture has no axis; a tap stays a tap. */
const SLOP = 8;
const ZOOM = 2.5;
/** A double tap is one ask to look closer: its second half does not zoom back out. */
const DOUBLE_MS = 350;

// Optional calls: jsdom (the component tests) has neither matchMedia nor Element.animate.
const still = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const fade = (el: Element | null | undefined, ms = 200) =>
  el?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });

export function FrameSwipe({
  prev,
  cur,
  next,
  onStep,
  onClose,
  room,
  api,
  zoom,
  children,
}: {
  prev: Slide | null;
  cur: Slide;
  next: Slide | null;
  /** Arrows and keys wrap; the swipe stops at the ends (`prev`/`next` null). */
  onStep: (d: 1 | -1) => void;
  onClose: () => void;
  /** The `.proof-lb` the frame sits in: it fades as the frame is pulled down, and on close. */
  room: React.RefObject<HTMLDivElement | null>;
  api: React.Ref<SwipeApi>;
  zoom?: boolean;
  children?: React.ReactNode;
}) {
  const track = React.useRef<HTMLDivElement>(null);
  const m = React.useRef({ x: 0, vx: 0, zx: 1, y: 0, vy: 0, pending: 0, run: 0, closing: false });
  const drag = React.useRef<{
    id: number;
    x0: number;
    y0: number;
    axis: "x" | "y" | null;
    /** Where the zoomed photo sat when the hand came down: this drag moves it, not the strip. */
    pan: { x: number; y: number } | null;
    s: { t: number; x: number; y: number }[];
  } | null>(null);
  const live = React.useRef({ prev, next, onStep, onClose });
  React.useLayoutEffect(() => {
    live.current = { prev, next, onStep, onClose };
  });

  const width = () => (track.current?.clientWidth ?? 0) + GAP;
  const height = () => track.current?.clientHeight || 1;
  const pane = () => track.current?.querySelector<HTMLElement>('[data-k="0"]');

  const z = React.useRef({ on: false, x: 0, y: 0, at: 0 });
  const paintZoom = (panning = false) => {
    const img = pane()?.querySelector("img");
    if (!img) return;
    const { on, x, y } = z.current;
    img.toggleAttribute("data-zoomed", on);
    img.toggleAttribute("data-pan", panning);
    img.style.transform = on ? `translate3d(${x}px,${y}px,0) scale(${ZOOM})` : "";
  };
  const unzoom = React.useCallback(() => {
    if (!z.current.on) return;
    z.current.on = false;
    for (const img of track.current?.querySelectorAll<HTMLElement>("img[data-zoomed]") ?? []) {
      img.removeAttribute("data-zoomed");
      img.style.transform = "";
    }
  }, []);
  /** The photo as drawn inside its box (`object-fit: contain`), before the zoom. */
  const drawn = () => {
    const img = pane()?.querySelector("img");
    if (!img) return { w: 0, h: 0 };
    const ratio = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : img.clientWidth / (img.clientHeight || 1);
    const w = Math.min(img.clientWidth, img.clientHeight * ratio);
    return { w, h: w / (ratio || 1) };
  };
  /** Zoomed to a place, kept so an edge of the photo never comes further in than the edge of the room. */
  const holdAt = (x: number, y: number) => {
    const { w, h } = drawn();
    const mx = Math.max(0, (w * ZOOM - (track.current?.clientWidth ?? 0)) / 2);
    const my = Math.max(0, (h * ZOOM - height()) / 2);
    Object.assign(z.current, { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) });
  };
  const tap = (e: React.PointerEvent<HTMLDivElement>) => {
    if (z.current.on) {
      if (e.timeStamp - z.current.at > DOUBLE_MS) unzoom();
      return;
    }
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left - box.width / 2;
    const py = e.clientY - box.top - box.height / 2;
    const { w, h } = drawn();
    if (Math.abs(px) > w / 2 || Math.abs(py) > h / 2) return; // beside the photo
    Object.assign(z.current, { on: true, at: e.timeStamp });
    holdAt(px * (1 - ZOOM), py * (1 - ZOOM));
    paintZoom();
  };

  const paint = React.useCallback(() => {
    const s = m.current;
    const t = track.current;
    if (!t) return;
    t.style.transform = s.x ? `translate3d(${s.x}px,0,0)` : "";
    const p = t.querySelector<HTMLElement>('[data-k="0"]');
    const share = Math.max(0, s.y) / (t.clientHeight || 1);
    if (p) p.style.transform = s.y ? `translate3d(0,${s.y}px,0) scale(${1 - 0.25 * Math.min(1, share)})` : "";
    room.current?.style.setProperty("--lbv", s.y > 0 ? String(Math.max(0, 1 - share * 1.6)) : "1");
  }, [room]);

  const stop = () => {
    cancelAnimationFrame(m.current.run);
    m.current.run = 0;
  };
  // One loop springs x and y home to 0. A step moves "home" by a frame (the layout effect below), never the loop.
  const settle = React.useCallback(() => {
    stop();
    let prevAt = 0;
    const tick = (now: number) => {
      const s = m.current;
      const dt = frameDt(now, prevAt);
      prevAt = now;
      const a = stepSpring({ x: s.x, v: s.vx }, 0, s.zx, dt);
      const b = stepSpring({ x: s.y, v: s.vy }, 0, 1, dt);
      Object.assign(s, { x: a.x, vx: a.v, y: b.x, vy: b.v });
      const done = springSettled(a, 0) && springSettled(b, 0);
      if (done) Object.assign(s, { x: 0, vx: 0, y: 0, vy: 0 });
      paint();
      s.run = done ? 0 : requestAnimationFrame(tick);
    };
    m.current.run = requestAnimationFrame(tick);
  }, [paint]);

  // A committed step: the new frame was a width away, so the strip carries that offset and springs on from there.
  React.useLayoutEffect(() => {
    const s = m.current;
    s.x += s.pending;
    if (!s.pending) Object.assign(s, { x: 0, vx: 0 });
    s.pending = 0;
    unzoom();
    paint();
  }, [cur.key, paint, unzoom]);
  React.useEffect(() => stop, []);

  const go = React.useCallback(
    (d: 1 | -1) => {
      const { prev, next, onStep } = live.current;
      if (still() || !(d === 1 ? next : prev)) {
        onStep(d);
        fade(track.current);
        return;
      }
      m.current.pending = d * width();
      m.current.zx = 1;
      onStep(d);
      settle();
    },
    [settle],
  );

  const close = React.useCallback(
    (vy = 0) => {
      const s = m.current;
      if (s.closing) return;
      s.closing = true;
      stop();
      unzoom();
      const ms = 220;
      const easing = "cubic-bezier(0.23, 1, 0.32, 1)";
      const r = room.current;
      const p = pane();
      if (!still() && p) {
        const y = s.y + Math.max(0, vy) * 120;
        const k = s.y > 0 ? 1 - 0.25 * Math.min(1, s.y / height()) : 1;
        p.animate?.([{ transform: p.style.transform || "none" }, { transform: `translate3d(0,${y}px,0) scale(${k * 0.94})` }], {
          duration: ms,
          easing,
          fill: "forwards",
        });
      }
      const out = r?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing, fill: "forwards" });
      if (out) out.onfinish = () => live.current.onClose();
      else live.current.onClose();
    },
    [room, unzoom],
  );

  React.useImperativeHandle(api, () => ({ go, close }), [go, close]);

  // Arrows and Escape, ahead of the gallery's own key handler (capture on window runs first; it is stopped there).
  React.useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) go(d);
      else if (e.key === "Escape") close();
      else return;
      e.stopImmediatePropagation();
    };
    addEventListener("keydown", k, true);
    return () => removeEventListener("keydown", k, true);
  }, [go, close]);

  const onPointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (e.button !== 0 || !e.isPrimary || m.current.closing) return;
    const s = m.current;
    stop(); // a hand put down mid-settle catches the strip where it is
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    drag.current = {
      id: e.pointerId,
      x0: e.clientX - s.x,
      y0: e.clientY - s.y,
      axis: Math.abs(s.x) > 1 ? "x" : Math.abs(s.y) > 1 ? "y" : null,
      pan: z.current.on ? { x: z.current.x, y: z.current.y } : null,
      s: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }],
    };
  };

  const onPointerMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    d.s.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    while (d.s.length > 2 && e.timeStamp - d.s[0].t > 100) d.s.shift();
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.axis) {
      if (Math.hypot(dx, dy) < SLOP) return;
      d.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
    }
    if (d.pan) {
      holdAt(d.pan.x + dx, d.pan.y + dy);
      paintZoom(true);
      return;
    }
    if (still()) return;
    const s = m.current;
    const { prev, next } = live.current;
    if (d.axis === "x") {
      const end = (dx < 0 && !next) || (dx > 0 && !prev);
      s.x = end ? rubberband(dx, width()) : dx;
    } else s.y = dy > 0 ? dy : rubberband(dy, height());
    paint();
  };

  const onPointerUp: React.PointerEventHandler<HTMLDivElement> = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (zoom && !d.axis) tap(e);
    else if (d.pan) return paintZoom();
    const s = m.current;
    const a = d.s[0];
    const b = d.s[d.s.length - 1];
    const dt = Math.max(1, b.t - a.t);
    const vx = (b.x - a.x) / dt;
    const vy = (b.y - a.y) / dt;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    const { prev, next, onStep } = live.current;
    if (still()) {
      if (d.axis === "x" && Math.abs(dx) > 50 && (dx < 0 ? next : prev)) {
        onStep(dx < 0 ? 1 : -1);
        fade(track.current);
      } else if (d.axis === "y" && dy > 80) close();
      return;
    }
    if (d.axis === "y" && s.y > 0 && (s.y > height() * 0.2 || s.y + vy * 200 > height() * 0.35)) return close(vy);
    if (d.axis === "x") {
      const step = releaseStep(s.x, vx, width(), Boolean(prev), Boolean(next));
      s.zx = dampingFor(vx);
      s.vx = launchSpeed(vx, -(s.x + step * width()), s.zx);
      if (step) {
        s.pending = step * width();
        onStep(step);
      }
    } else s.vy = vy * 1000;
    settle();
  };

  // A cancel (a system gesture, a second finger) only springs home: it never steps or closes.
  const onPointerCancel: React.PointerEventHandler<HTMLDivElement> = () => {
    if (!drag.current) return;
    if (drag.current.pan) paintZoom();
    drag.current = null;
    settle();
  };

  const slides: [Slide | null, number][] = [
    [prev, -1],
    [cur, 0],
    [next, 1],
  ];
  return (
    <div className="proof-li" data-swipe="" data-zoom={zoom || undefined}>
      <div
        ref={track}
        className="pls-track"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        {slides.map(([sl, k]) =>
          sl ? (
            <div
              key={sl.key}
              className="pls-pane"
              data-k={k}
              aria-hidden={k ? true : undefined}
              style={{ translate: k ? `calc(${k} * (100% + ${GAP}px))` : undefined }}
            >
              {sl.node}
            </div>
          ) : null,
        )}
      </div>
      {children}
    </div>
  );
}
