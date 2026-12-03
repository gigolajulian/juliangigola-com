"use client";

/* ── back from a lead: the browser's own back, and an edge swipe in the app ──
 * Behind ?swipeback=1 until Julian has tried it on his iPhone (2026-12-02).
 * An open lead is a history entry, so Safari's own edge swipe, a browser's Back
 * and Android's back close it instead of leaving the desk. The home-screen app
 * has no back gesture of its own, so there the lead follows a finger dragged in
 * from the left edge: past a third of the screen, or flicked, it closes; let go
 * short and it settles back. A touch while it moves catches it again.
 * ─────────────────────────────────────────────────────────────────────── */

import * as React from "react";
import { qflag } from "@/lib/flags/query";

export const swipeBackOn = () => qflag("swipeback", "1");

/** The installed app: no browser bar, so no back swipe of its own. */
export const isStandalone = () =>
  typeof window !== "undefined" &&
  (matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);

/** An open lead as one history entry: back closes it; closing it any other way takes the entry off again. */
export function useLeadHistory(on: boolean, open: string | null, close: () => void) {
  const pushed = React.useRef(false);
  // our own history.back() after a close in the page: its popstate is not a second back
  const skip = React.useRef(false);
  React.useEffect(() => {
    if (!on) return;
    if (open && !pushed.current) {
      history.pushState(null, "", location.href);
      pushed.current = true;
    } else if (!open && pushed.current) {
      pushed.current = false;
      skip.current = true;
      history.back();
    }
  }, [on, open]);
  React.useEffect(() => {
    if (!on) return;
    const pop = () => {
      if (skip.current) skip.current = false;
      else if (pushed.current) {
        pushed.current = false;
        close();
      }
    };
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, [on, close]);
}

/** How far in from the left edge a drag may start. */
const EDGE = 24;
const EASE = "cubic-bezier(.23,1,.32,1)";

/**
 * The page under an open lead, and the lead over it. `under` keeps its place in the tree whether a lead is open
 * or not, so closing one never remounts the page below. With `live` (the installed app) the lead can be dragged
 * off from the left edge; `back` closes it.
 */
export function EdgeBack({ under, back, live, children }: { under: React.ReactNode; back: () => void; live: boolean; children: React.ReactNode }) {
  const [dragging, setDragging] = React.useState(false);
  const over = React.useRef<HTMLDivElement>(null);
  const below = React.useRef<HTMLDivElement>(null);
  const lead = children != null && children !== false;

  // The lead covers the page below with the desk's own ground: in dark glass that is the desk's gradient, since the
  // panels themselves are see-through there.
  React.useLayoutEffect(() => {
    const el = over.current;
    const desk = el?.closest<HTMLElement>("[data-astryx-desk]");
    if (!el || !desk) return;
    const cs = getComputedStyle(desk);
    if (cs.backgroundImage !== "none" || cs.backgroundColor !== "rgba(0, 0, 0, 0)") el.style.background = cs.background;
  }, [lead]);

  React.useEffect(() => {
    const el = over.current;
    if (!live || !lead || !el) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let mode: "" | "maybe" | "pan" = "";
    let x0 = 0,
      y0 = 0,
      dx = 0,
      v = 0,
      lastX = 0,
      lastT = 0;
    const put = (x: number, ms: number) => {
      const t = ms ? `transform ${ms}ms ${calm ? "linear" : EASE}` : "none";
      el.style.transition = t;
      el.style.transform = x ? `translate3d(${x}px,0,0)` : "";
      const b = below.current;
      if (b) {
        b.style.transition = t;
        // the page below drifts in from a little to the left, as on iOS; still with reduced motion
        b.style.transform = calm || !x ? "" : `translate3d(${(x / el.offsetWidth - 1) * 25}%,0,0)`;
      }
    };
    const at = () => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41 || 0;
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      const now = at();
      // at rest only from the edge; moving, a touch anywhere on it catches it
      if (!now && x > EDGE) return;
      mode = now ? "pan" : "maybe";
      x0 = x - now;
      y0 = e.touches[0].clientY;
      dx = now;
      v = 0;
      lastX = x;
      lastT = e.timeStamp;
      put(now, 0);
      setDragging(true);
    };
    const move = (e: TouchEvent) => {
      if (!mode) return;
      const x = e.touches[0].clientX;
      const y = e.touches[0].clientY;
      if (mode === "maybe") {
        const mx = x - x0;
        const my = Math.abs(y - y0);
        if (Math.max(Math.abs(mx), my) < 8) return;
        // only a rightward, mostly sideways drag is ours: a scroll or a row's own swipe keeps its touch
        if (mx <= 0 || my > mx) {
          mode = "";
          setDragging(false);
          return;
        }
        mode = "pan";
      }
      e.preventDefault();
      dx = Math.max(0, x - x0);
      const dt = e.timeStamp - lastT;
      if (dt > 0) v = 0.8 * ((x - lastX) / dt) + 0.2 * v;
      lastX = x;
      lastT = e.timeStamp;
      put(dx, 0);
    };
    const end = () => {
      if (mode !== "pan") {
        mode = "";
        return;
      }
      mode = "";
      const w = el.offsetWidth;
      const go = v > 0.5 || (dx > w / 3 && v > -0.2);
      const ms = calm ? 150 : Math.round(Math.min(320, Math.max(160, ((go ? w - dx : dx) / Math.max(Math.abs(v), 0.6)) * 1.2)));
      put(go ? w : 0, ms);
      const done = () => {
        el.removeEventListener("transitionend", done);
        setDragging(false);
        if (go) back();
      };
      el.addEventListener("transitionend", done);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [live, lead, back]);

  const showUnder = !lead || dragging;
  return (
    <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
      <div ref={below} aria-hidden={lead || undefined} style={{ position: "absolute", inset: 0, pointerEvents: lead ? "none" : undefined }}>
        {showUnder ? under : null}
      </div>
      {lead ? (
        <div
          ref={over}
          style={{
            position: "absolute",
            inset: 0,
            background: "var(--color-background-body)",
            boxShadow: dragging ? "-12px 0 32px -16px rgba(0,0,0,.55)" : undefined,
          }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
