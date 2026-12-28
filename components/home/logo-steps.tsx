"use client";

import { useEffect, useRef } from "react";

/* The homepage client bar: whole logos standing still, the row moving along by one every 2.4 seconds
   (Julian's mock, "Homepage logo bar", 2026-12-27). The lead logo fades out and goes to the end of the line. */
const EVERY = 2400; // ms from one move to the next
const TRAVEL = 850; // ms each logo glides
const LAG = 52; // ms each logo follows the one before it
const GLIDE = "cubic-bezier(.61,.03,.16,1)";

export function LogoSteps({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const set = [...row.children];
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    let moves: Animation[] = [],
      timer = 0,
      seen = false,
      over = false,
      focused = false;
    const across = () => Math.round(row.clientWidth / (set[0] as HTMLElement).offsetWidth) || 1;
    const rest = () => {
      clearTimeout(timer);
      if (!seen || over || focused || calm.matches || moves.length) return;
      timer = window.setTimeout(move, EVERY - TRAVEL - across() * LAG);
    };
    const settle = () => {
      moves.forEach((m) => m.cancel());
      moves = [];
    };
    const move = () => {
      const n = across();
      const mine = (moves = [...row.children].slice(0, n + 1).map((el, i) =>
        el.animate(
          [
            { transform: "none", opacity: i < n ? 1 : 0 },
            { transform: "translateX(-100%)", opacity: i ? 1 : 0 },
          ],
          { duration: TRAVEL, delay: i * LAG, easing: GLIDE, fill: "both" },
        ),
      ));
      Promise.all(mine.map((m) => m.finished)).then(
        () => {
          if (moves !== mine) return;
          row.append(row.firstElementChild!);
          settle();
          rest();
        },
        () => {}, // cancelled: focus arrived, or the page is gone
      );
    };
    const see = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      rest();
    });
    see.observe(row);
    // Pointing or tabbing to it holds it (WCAG 2.2.2). A move under way ends first, except under the keyboard:
    // sending the focused logo to the end of the line would drop its focus.
    const enter = () => {
      over = true;
      rest();
    };
    const leave = () => {
      over = false;
      rest();
    };
    const focus = (e: FocusEvent) => {
      if (!(e.target as Element).matches(":focus-visible")) return;
      focused = true;
      settle();
      rest();
    };
    const blur = (e: FocusEvent) => {
      // the window losing focus fires this too, with the logo still focused
      if (row.contains(e.relatedTarget as Node | null) || row.contains(document.activeElement)) return;
      focused = false;
      row.scrollLeft = 0; // focus may have scrolled a later logo into view
      rest();
    };
    row.addEventListener("pointerenter", enter);
    row.addEventListener("pointerleave", leave);
    row.addEventListener("focusin", focus);
    row.addEventListener("focusout", blur);
    calm.addEventListener("change", rest);
    return () => {
      seen = false;
      clearTimeout(timer);
      settle();
      see.disconnect();
      row.removeEventListener("pointerenter", enter);
      row.removeEventListener("pointerleave", leave);
      row.removeEventListener("focusin", focus);
      row.removeEventListener("focusout", blur);
      calm.removeEventListener("change", rest);
      row.append(...set); // React's own order back
    };
  }, []);
  return (
    <div className="mt-lg-row" ref={ref}>
      {children}
    </div>
  );
}
