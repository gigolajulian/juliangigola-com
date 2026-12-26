"use client";

/* ── the desk's pages as a phone stacks them ──────────────────────────────
 * On by default (Julian, 2026-12-02); ?swipeback=0 turns it off.
 * A lead, or a page opened from More, pushes in from the right over the page
 * it came from, which slides a little left and dims; back reverses it. Each
 * level is a history entry, so Safari's own edge swipe, a browser's Back and
 * Android's back step back inside the desk instead of leaving it. The
 * home-screen app has no back gesture of its own, so there the page follows a
 * finger dragged in from the left edge: past a third of the screen, or
 * flicked, it goes; let go short and it settles back. Any motion can be caught
 * mid-way. Reduced motion: pushes and backs fade.
 * ─────────────────────────────────────────────────────────────────────── */

import * as React from "react";
import { qflag } from "@/lib/flags/query";
import { LEADS_IOS } from "@/lib/flags/leadsios";

// on for everyone since Julian's "on by default" (2026-12-02); ?swipeback=0 turns it off
export const swipeBackOn = () => !qflag("swipeback", "0");

/** The page itself never scrolls or bounces, so the tab bar and header stay put through a scroll or a pull to refresh:
 *  only the desk's own scroll area moves. */
export const STILL_CSS =
  "html:has([data-astryx-desk][data-motion]),html:has([data-astryx-desk][data-motion]) body{overflow:hidden;overscroll-behavior:none}";

/** The installed app: no browser bar, so no back swipe of its own. */
export const isStandalone = () =>
  typeof window !== "undefined" &&
  (matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);

/** A pushed page (`open`: its key) as one history entry: back closes it; closing it any other way takes the entry off. */
export function useLeadHistory(on: boolean, open: string | null, close: () => void) {
  const pushed = React.useRef(false);
  // our own history.back() after a close in the page: its popstate is not a second back
  const skip = React.useRef(false);
  // Layout, both: a Back right after the page changes finds the entry there and closes what is up now.
  React.useLayoutEffect(() => {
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
  React.useLayoutEffect(() => {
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
/** A push or a back, at rest speed. */
const MS = 500;
/** The page below: how far left it sits under a pushed page, and how dark. */
const SHIFT = 0.28;
const DIM = 0.32;
/** The Leads on iPhone mock's dim (lib/flags/leadsios.ts); the shift and the spring were already its own. */
const DIM_IOS = 0.22;
// A critically damped spring (no overshoot, as iOS pushes a page), sampled for CSS linear().
const SPRING = `linear(${Array.from({ length: 21 }, (_, i) => {
  const t = (i / 20) * 9.5;
  return (1 - (1 + t) * Math.exp(-t)).toFixed(4);
}).join(",")})`;

/**
 * A pushed page over the page it came from. `under` keeps its place in the tree whether something is pushed or
 * not, so going back never remounts the page below. `depth` rising pushes `top` in; `popRef` gets the animated back
 * (a back button calls it); `pop` is the state change when that animation ends, or an edge swipe commits. With `live`
 * (the installed app) the top page can be dragged off from the left edge. With `pushed`, `top` stays mounted (hidden)
 * while it is not pushed, so what it holds (an editor's draft) survives going back; `depth` still says when it pushes.
 */
export function EdgeBack({
  under,
  top,
  depth,
  pop,
  popRef,
  live,
  pushed,
}: {
  under: React.ReactNode;
  top: React.ReactNode;
  depth: number;
  pop: () => void;
  popRef?: React.RefObject<(() => void) | null>;
  live: boolean;
  pushed?: boolean;
}) {
  const [moving, setMoving] = React.useState(false);
  const over = React.useRef<HTMLDivElement>(null);
  const below = React.useRef<HTMLDivElement>(null);
  const shade = React.useRef<HTMLDivElement>(null);
  const was = React.useRef(depth);
  // what to run when the motion under way ends; a newer motion replaces it
  const after = React.useRef<(() => void) | null>(null);
  const has = top != null && top !== false;
  const shown = pushed ?? has;

  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** The top page `x` px from its place (0 in, its width out), over `ms`; reduced motion fades instead of sliding. */
  const put = React.useCallback((x: number, ms: number, fade = false) => {
    const el = over.current;
    if (!el) return;
    const w = el.offsetWidth || 1;
    const f = Math.min(1, Math.max(0, x / w));
    const t = ms ? `${ms}ms ${fade ? "linear" : SPRING}` : "0s";
    el.style.transition = `transform ${t}, opacity ${t}`;
    el.style.transform = fade || !x ? "" : `translate3d(${x}px,0,0)`;
    el.style.opacity = fade ? String(1 - f) : "";
    if (below.current) {
      below.current.style.transition = `transform ${t}`;
      below.current.style.transform = fade || f === 1 ? "" : `translate3d(${-(1 - f) * SHIFT * 100}%,0,0)`;
    }
    if (shade.current) {
      shade.current.style.transition = `opacity ${t}`;
      shade.current.style.opacity = String((1 - f) * (LEADS_IOS ? DIM_IOS : DIM));
    }
  }, []);
  const at = () => {
    const el = over.current;
    if (!el) return 0;
    const cs = getComputedStyle(el);
    if (cs.opacity !== "1" && cs.transform === "none") return (1 - Number(cs.opacity)) * el.offsetWidth;
    return new DOMMatrixReadOnly(cs.transform).m41 || 0;
  };
  /** Move to `x` from wherever it is now, then `then`. */
  const go = React.useCallback(
    (x: number, ms: number, then?: () => void, fade = false) => {
      const el = over.current;
      if (!el) return then?.();
      put(x, ms, fade);
      const done = () => {
        if (after.current !== done) return;
        after.current = null;
        el.removeEventListener("transitionend", end);
        then?.();
      };
      const end = (e: TransitionEvent) => e.target === el && done();
      after.current = done;
      el.addEventListener("transitionend", end);
      // a transition the browser skips (hidden tab, nothing to move) still ends
      window.setTimeout(done, ms + 80);
    },
    [put],
  );

  // A deeper page pushes in: it starts off to the right, the page below in place, then both move.
  React.useLayoutEffect(() => {
    const deeper = depth > was.current;
    was.current = depth;
    if (!deeper || !shown || !over.current) return;
    const fade = calm();
    setMoving(true);
    put(over.current.offsetWidth, 0, fade);
    requestAnimationFrame(() => requestAnimationFrame(() => go(0, fade ? 200 : MS, () => setMoving(false), fade)));
  }, [depth, shown, put, go]);

  /** Back with the motion: the page slides off (or fades), then the state changes. */
  const back = React.useCallback(() => {
    const el = over.current;
    if (!el) return pop();
    const fade = calm();
    setMoving(true);
    go(el.offsetWidth, fade ? 200 : MS * 0.8, () => {
      setMoving(false);
      pop();
    }, fade);
  }, [go, pop]);
  React.useLayoutEffect(() => {
    if (!popRef) return;
    popRef.current = back;
    return () => {
      popRef.current = null;
    };
  }, [popRef, back]);

  // The edge drag, in the installed app only (Safari draws its own).
  React.useLayoutEffect(() => {
    const el = over.current;
    if (!live || !shown || !el) return;
    let mode: "" | "maybe" | "pan" = "";
    let x0 = 0,
      y0 = 0,
      dx = 0,
      v = 0,
      lastX = 0,
      lastT = 0;
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      const now = at();
      // at rest only from the edge; moving, a touch anywhere on it catches it
      if (!now && x > EDGE) return;
      // a pushed page inside another pushed page: this one takes the touch, the outer one must not also pan
      e.stopPropagation();
      after.current = null;
      mode = now ? "pan" : "maybe";
      x0 = x - now;
      y0 = e.touches[0].clientY;
      dx = now;
      v = 0;
      lastX = x;
      lastT = e.timeStamp;
      put(now, 0);
      setMoving(true);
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
          setMoving(false);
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
      const leave = v > 0.5 || (dx > w / 3 && v > -0.2);
      // the rest of the way at about the finger's speed, inside the spring's own range
      const ms = Math.round(Math.min(MS, Math.max(220, ((leave ? w - dx : dx) / Math.max(Math.abs(v), 0.5)) * 2.2)));
      go(leave ? w : 0, ms, () => {
        setMoving(false);
        if (leave) pop();
      });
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
  }, [live, shown, pop, put, go]);

  // The page below keeps the push's shift and dim as inline styles. Back and the edge drag clear them by sliding the top
  // page off (f = 1), but a tab or the browser's back just unmounts the top page, so with nothing pushed they are cleared here.
  React.useLayoutEffect(() => {
    if (shown) return;
    for (const el of [below.current, shade.current, over.current]) if (el) el.style.transition = el.style.transform = "";
    if (shade.current) shade.current.style.opacity = "0";
    if (over.current) over.current.style.opacity = "";
  }, [shown]);

  // The top page covers the one below with the desk's own ground: in dark glass that is the desk's gradient, since
  // the panels themselves are see-through there.
  React.useLayoutEffect(() => {
    const el = over.current;
    const desk = el?.closest<HTMLElement>("[data-astryx-desk]");
    if (!el || !desk) return;
    const cs = getComputedStyle(desk);
    if (cs.backgroundImage !== "none" || cs.backgroundColor !== "rgba(0, 0, 0, 0)") el.style.background = cs.background;
  }, [shown]);

  return (
    <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
      <div ref={below} aria-hidden={shown || undefined} style={{ position: "absolute", inset: 0, pointerEvents: shown ? "none" : undefined }}>
        {!shown || moving ? under : null}
        <div ref={shade} style={{ position: "absolute", inset: 0, background: "#000", opacity: 0, pointerEvents: "none" }} />
      </div>
      {has ? (
        <div
          ref={over}
          data-layer=""
          style={{
            position: "absolute",
            inset: 0,
            background: "var(--color-background-body)",
            boxShadow: moving ? "-12px 0 32px -16px rgba(0,0,0,.55)" : undefined,
            display: shown ? undefined : "none",
          }}
        >
          {top}
        </div>
      ) : null}
    </div>
  );
}
