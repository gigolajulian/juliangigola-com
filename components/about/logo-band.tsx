"use client";

import { useEffect, useRef, useState } from "react";
import { cssDrift, driftLoop } from "@/lib/motion/drift";

/* The client marks on the homepage and the city pages (a2): one line that drifts
   and that scroll pushes, the numbers V4's band uses (mt/motion/commissions.ts).
   The row scrolls sideways natively: that is its touch and reduced-motion form. */
const IDLE = 0.028; // px/ms
const GAIN = 0.0012; // px/ms of push per px scrolled in a frame
const MAX = 0.6; // px/ms
const MAX_PHONE = 0.35;

export function LogoBand({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [phone, setPhone] = useState<boolean>();
  useEffect(() => {
    const row = ref.current;
    const track = row?.firstElementChild as HTMLElement | null;
    if (!row || !track || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // the marks and their spacing change size at the phone width, so the loop is measured again there
    const mq = matchMedia("(max-width: 700px)");
    const again = () => setPhone(mq.matches);
    mq.addEventListener("change", again);
    const off = () => mq.removeEventListener("change", again);
    const set = [...track.children];
    const w = track.scrollWidth; // one set, before any copy
    if (!w) return off;
    const copies: Element[] = [];
    const fill = () => {
      // enough copies that the line never runs out
      for (let n = (Math.ceil(row.clientWidth / w) + 1) * set.length; track.children.length < n;) {
        for (const c of set) {
          const k = c.cloneNode(true) as Element;
          k.setAttribute("aria-hidden", "true");
          k.setAttribute("inert", ""); // copies of links stay out of the tab order
          copies.push(track.appendChild(k));
        }
      }
    };
    const ro = new ResizeObserver(fill);
    ro.observe(row);
    const max = matchMedia("(pointer:coarse)").matches ? MAX_PHONE : MAX;
    let v = IDLE,
      kick = 0,
      last = 0,
      y = scrollY,
      hover = false,
      raf = 0,
      seen = false;
    // the push from scroll, eased into the speed: the same numbers either way
    const step = (t: number) => {
      const dt = Math.min(t - (last || t), 50);
      last = t;
      const dy = scrollY - y;
      y = scrollY;
      kick = Math.max(-max, Math.min(max, kick * 0.94 ** (dt / 16.7) + dy * GAIN));
      v += ((hover ? 0 : IDLE) + kick - v) * (1 - Math.exp(-dt / 180));
      return dt;
    };
    let x = 0;
    let tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const dt = step(t);
      x = (((x + v * dt) % w) + w) % w;
      track.style.transform = `translate3d(${-x}px,0,0)`;
    };
    let wake = () => {};
    let drift: Animation | null = null;
    if (cssDrift()) {
      // The drift runs on the compositor; script only while a push or a hover change is settling.
      const a = (drift = driftLoop(track, w, IDLE));
      tick = (t: number) => {
        step(t);
        const to = hover ? 0 : IDLE;
        if (Math.abs(kick) < 0.0005) kick = 0;
        if (!kick && Math.abs(to - v) < 0.0005) v = to;
        a.playbackRate = v / IDLE;
        raf = kick || v !== to ? requestAnimationFrame(tick) : 0;
      };
      wake = () => {
        if (seen && !raf) {
          last = 0;
          raf = requestAnimationFrame(tick);
        }
      };
      addEventListener("scroll", wake, { passive: true });
    }
    // only while the band is on screen
    const see = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      y = scrollY;
      seen = e.isIntersecting;
      if (drift) {
        if (seen) drift.play();
        else drift.pause();
        wake();
      } else if (seen) raf = requestAnimationFrame(tick);
    });
    see.observe(row);
    const enter = () => {
      hover = true;
      wake();
    };
    const leave = () => {
      hover = false;
      wake();
    };
    // Keyboard focus holds it too, so the arrow keys scroll a still row (WCAG 2.2.2).
    row.addEventListener("pointerenter", enter);
    row.addEventListener("pointerleave", leave);
    row.addEventListener("focus", enter);
    row.addEventListener("blur", leave);
    return () => {
      off();
      cancelAnimationFrame(raf);
      drift?.cancel();
      removeEventListener("scroll", wake);
      ro.disconnect();
      see.disconnect();
      row.removeEventListener("pointerenter", enter);
      row.removeEventListener("pointerleave", leave);
      row.removeEventListener("focus", enter);
      row.removeEventListener("blur", leave);
      copies.forEach((n) => n.remove());
      track.style.transform = "";
    };
  }, [phone]);
  return (
    // It scrolls sideways, so it takes focus for keyboard scrolling (axe scrollable-region-focusable).
    <div className="lg-row" ref={ref} tabIndex={0} role="region" aria-label="Client marks">
      <div className="lg">{children}</div>
    </div>
  );
}
