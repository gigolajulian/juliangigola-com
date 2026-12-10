"use client";

/* ── pull to refresh, the way iOS draws it ───────────────────────
 * The installed app on iPhone and iPad has no browser bar to reload, and a
 * scroll area of the desk would only bounce. At the top of the desk, a touch
 * pulled down drags the page after the finger with growing resistance, and
 * an iOS activity indicator fills in spoke by spoke in the gap above it.
 * Released past `ARM` px, the page holds at the indicator, which spins until
 * the reload settles, then springs back; released short, it springs back at
 * once. On a PC or Mac the same pull comes from the wheel or trackpad: a
 * scroll up that starts with the page already at the top pulls it down, and
 * when the scrolling stops it refreshes or springs back the same way. A
 * scroll that only arrives at the top (momentum included) never pulls. The
 * drag writes styles straight to the two elements, so a pull never
 * re-renders the desk.
 * Reduced motion: no spring, no spin.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";

/** Pull (after resistance) at which a release refreshes. */
export const ARM = 64;
/** Where the page holds while the reload runs. */
const HOLD = 52;
/** The most the page moves, however far the finger goes. */
const MAX = 140;
const SPOKES = 8;
const SPRING = "transform 420ms cubic-bezier(.2,.9,.25,1)";
/** Wheel and trackpad pixels to finger pixels: a mouse needs three quick notches to arm, a trackpad a short swipe. */
export const WHEEL = 0.35;
/** A wheel gesture ends after this long with no events: the trackpad's finger lift, or the last notch. */
export const WHEEL_IDLE = 160;
/** A wheel event this long after the last one starts a new gesture. */
const WHEEL_GAP = 250;

/** The page's offset for a finger `d` px down: one to one at first, then slower, never past MAX. */
export const resist = (d: number) => (d <= 0 ? 0 : MAX * (1 - Math.exp(-d / MAX)));

/** Spokes shown for a pull: none until a third of the way, all eight at ARM. */
export const spokesFor = (off: number) => Math.max(0, Math.min(SPOKES, Math.round(((off - ARM / 3) / (ARM - ARM / 3)) * SPOKES)));

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether nothing between the touched element and the page is scrolled down: only then is a pull a refresh. */
const atTop = (el: Element | null) => {
  for (; el; el = el.parentElement) if (el.scrollTop > 0) return false;
  return true;
};

/**
 * The desk's page with pull to refresh around it. `onPull` reloads and settles when done; `enabled` is read as each
 * touch starts (off with a lead open, which may hold typing). `onPulled` runs on every refresh, before the reload.
 */
export function PullRefresh({
  onPull,
  onPulled,
  enabled,
  children,
}: {
  onPull: () => Promise<unknown>;
  onPulled?: () => void;
  enabled: React.RefObject<boolean>;
  children: React.ReactNode;
}) {
  const page = React.useRef<HTMLDivElement>(null);
  const wheel = React.useRef<HTMLDivElement>(null);
  const [spinning, setSpinning] = React.useState(false);
  const busy = React.useRef(false);

  React.useEffect(() => {
    let x0 = 0,
      y0 = -1,
      off = 0;
    const draw = (o: number, animate: boolean) => {
      off = o;
      const p = page.current,
        w = wheel.current;
      if (!p || !w) return;
      const move = animate && !reduced() ? SPRING : "none";
      p.style.transition = move;
      w.style.transition = move === "none" ? "none" : `${SPRING}, opacity 200ms`;
      // No transform at rest: a transformed page would hold the desk's fixed sheets and menus inside it.
      p.style.transform = o > 0 ? `translate3d(0,${o}px,0)` : "";
      // The indicator rides in the middle of the gap, growing in as it fills.
      w.style.transform = `translate3d(-50%,${Math.max(0, o / 2 - 14)}px,0) scale(${0.6 + 0.4 * Math.min(1, o / ARM)})`;
      w.style.opacity = o > 8 ? "1" : "0";
      const shown = busy.current ? SPOKES : spokesFor(o);
      w.querySelectorAll("rect").forEach((r, i) => (r.style.visibility = i < shown ? "visible" : "hidden"));
    };
    const start = (e: TouchEvent) => {
      if (busy.current) return;
      y0 = enabled.current && e.touches.length === 1 && atTop(e.target as Element) ? e.touches[0].clientY : -1;
      x0 = e.touches[0].clientX;
    };
    const move = (e: TouchEvent) => {
      if (y0 < 0) return;
      const d = e.touches[0].clientY - y0;
      // A sideways swipe (the week strip, a tab row, the edge back) is not a pull; nor is a scroll up.
      if (Math.abs(e.touches[0].clientX - x0) > Math.max(24, d) || (d < 0 && off === 0)) {
        y0 = -1;
        if (off) draw(0, true);
        return;
      }
      // While pulling, the scroll area under the finger must not bounce on its own as well.
      if (d > 0 && e.cancelable) e.preventDefault();
      draw(resist(d), false);
    };
    // Past the line: hold, spin until the reload settles (half a second at least, so it reads), then spring back.
    const release = (ok: boolean) => {
      if (!ok || off < ARM) return draw(0, true);
      busy.current = true;
      setSpinning(true);
      draw(HOLD, true);
      onPulled?.();
      const shortest = new Promise((r) => setTimeout(r, 500));
      Promise.allSettled([onPull(), shortest]).then(() => {
        busy.current = false;
        setSpinning(false);
        draw(0, true);
      });
    };
    const end = (e: TouchEvent) => {
      if (y0 < 0) return;
      y0 = -1;
      release(e.type === "touchend");
    };
    let last = -Infinity,
      live = false,
      pulled = 0,
      idle: ReturnType<typeof setTimeout> | undefined;
    const wheelMove = (e: WheelEvent) => {
      const fresh = e.timeStamp - last > WHEEL_GAP;
      last = e.timeStamp;
      if (busy.current || e.ctrlKey) return; // ctrl + wheel zooms
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
      if (fresh) live = enabled.current && dy < 0 && atTop(e.target as Element);
      if (!live || Math.abs(e.deltaX) > Math.abs(dy)) return;
      pulled = Math.max(0, pulled - dy * WHEEL);
      if (!pulled) {
        live = false;
        return draw(0, true);
      }
      if (e.cancelable) e.preventDefault();
      draw(resist(pulled), false);
      clearTimeout(idle);
      idle = setTimeout(() => {
        live = false;
        pulled = 0;
        release(true);
      }, WHEEL_IDLE);
    };
    addEventListener("wheel", wheelMove, { passive: false });
    addEventListener("touchstart", start, { passive: true });
    addEventListener("touchmove", move, { passive: false });
    addEventListener("touchend", end);
    addEventListener("touchcancel", end);
    return () => {
      removeEventListener("touchstart", start);
      removeEventListener("touchmove", move);
      removeEventListener("touchend", end);
      removeEventListener("touchcancel", end);
      removeEventListener("wheel", wheelMove);
      clearTimeout(idle);
    };
  }, [onPull, onPulled, enabled]);

  return (
    <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
      <div
        ref={wheel}
        role="status"
        aria-label={spinning ? "Refreshing" : undefined}
        style={{ position: "absolute", zIndex: 5, top: 0, left: "50%", width: 28, height: 28, opacity: 0, pointerEvents: "none" }}
      >
        <svg
          viewBox="0 0 28 28"
          width={28}
          height={28}
          style={{
            color: "var(--color-text-secondary)",
            animation: spinning && !reduced() ? "jg-pull-spin 0.8s steps(8) infinite" : undefined,
          }}
        >
          {Array.from({ length: SPOKES }, (_, i) => (
            <rect
              key={i}
              x={12.75}
              y={3}
              width={2.5}
              height={7}
              rx={1.25}
              fill="currentColor"
              // the last spoke is the brightest, so a clockwise turn leads with it, as iOS's does
              opacity={0.3 + i * 0.1}
              transform={`rotate(${i * (360 / SPOKES)} 14 14)`}
              style={{ visibility: "hidden" }}
            />
          ))}
        </svg>
        <style>{"@keyframes jg-pull-spin{to{transform:rotate(360deg)}}"}</style>
      </div>
      <div ref={page} style={{ height: "100%" }}>
        {children}
      </div>
    </div>
  );
}
