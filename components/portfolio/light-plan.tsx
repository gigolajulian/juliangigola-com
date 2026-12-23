"use client";

import * as React from "react";
import { BEAMS, LIGHTS, VIEW, scene } from "@/lib/work/light-plan";

/* Valgur's lighting setup (lib/work/light-plan.ts). It is drawn on the server from overhead, turns to a three-quarter view with the
   page's scroll, and holds still when the page does. The beams come on one after another, once. Reduced motion keeps the overhead
   view with every light on. The list under the text shows one light at a time. */

const START = scene(0);

export function LightPlan({ children }: { children: React.ReactNode }) {
  const box = React.useRef<HTMLDivElement>(null);
  // undefined until the first press, 0 with every light on after it: only the opening plays the slow, one by one entrance
  const [lit, setLit] = React.useState<number>();

  React.useEffect(() => {
    const el = box.current;
    if (!el) return;
    const paths = el.querySelectorAll("path");
    const grads = el.querySelectorAll("linearGradient");
    const tags = el.querySelectorAll("span");
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let at = 0;
    let want = 0;
    let raf = 0;
    const draw = (v: number) => {
      at = v;
      const s = scene(v);
      el.style.setProperty("--e", v.toFixed(3));
      s.paths.forEach((p, i) => paths[i].setAttribute("d", p.d));
      s.gradients.forEach((g, i) => ["x1", "y1", "x2", "y2"].forEach((k, j) => grads[i].setAttribute(k, g[j])));
      s.tags.forEach(({ left, top, transform, opacity }, i) =>
        Object.assign(tags[i].style, { left, top, transform, opacity: String(opacity) }),
      );
    };
    // overhead while its middle is under 60% of the screen, tilted by the time it reaches 30%
    const goal = () => {
      if (still.matches) return 0;
      const b = el.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (innerHeight * 0.6 - (b.top + b.height / 2)) / (innerHeight * 0.3)));
      return t * t * (3 - 2 * t);
    };
    const step = () => {
      raf = 0;
      const d = want - at;
      if (Math.abs(d) < 0.002) {
        if (d) draw(want);
        return;
      }
      draw(at + d * 0.18);
      raf = requestAnimationFrame(step);
    };
    const go = () => {
      want = goal();
      if (!raf && want !== at) raf = requestAnimationFrame(step);
    };
    // the beams wait only when the plan is still to come, and only once the observer that shows them has run
    const show = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) {
          if (!still.matches && e.boundingClientRect.top > innerHeight) el.dataset.wait = "";
          return;
        }
        delete el.dataset.wait;
        show.disconnect();
      },
      { threshold: 0.35 },
    );
    show.observe(el);
    go();
    addEventListener("scroll", go, { passive: true });
    addEventListener("resize", go);
    still.addEventListener("change", go);
    return () => {
      show.disconnect();
      cancelAnimationFrame(raf);
      removeEventListener("scroll", go);
      removeEventListener("resize", go);
      still.removeEventListener("change", go);
    };
  }, []);

  return (
    <>
      <div
        ref={box}
        className="lp"
        role="img"
        aria-label="Lighting setup, seen from above and then from the side. A projector behind the camera throws clouds on the background. A bright light beside the camera hits a mirror hung above the two musicians, and the mirror sends it down onto them. The key is on camera right, their left. The side light is on camera left, their right."
        data-lit={lit}
      >
        <svg viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} aria-hidden="true">
          <defs>
            {START.gradients.map(([x1, y1, x2, y2], i) => (
              <linearGradient key={i} id={`lp${i + 1}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
                <stop stopColor="var(--beam)" stopOpacity={BEAMS[i][0]} />
                <stop offset="1" stopColor="var(--beam)" stopOpacity={BEAMS[i][1]} />
              </linearGradient>
            ))}
          </defs>
          {START.paths.map((p, i) => (
            <path
              key={i}
              d={p.d}
              className={p.beam ? (lit && lit !== p.light ? "bm off" : "bm") : p.cls || undefined}
              fill={p.beam ? `url(#lp${p.beam})` : undefined}
              style={p.light ? ({ "--i": p.light - 1 } as React.CSSProperties) : undefined}
            />
          ))}
        </svg>
        {START.tags.map(({ text, ...style }) => (
          <span key={text} className="lbl" aria-hidden="true" style={style}>
            {text}
          </span>
        ))}
      </div>
      <div className="cs-tx">
        {children}
        <div className="lp-list" role="group" aria-label="Show one light at a time">
          {LIGHTS.map(([name, what], i) => (
            <button key={name} type="button" aria-pressed={lit === i + 1} onClick={() => setLit(lit === i + 1 ? 0 : i + 1)}>
              <span className="lbl">{name}</span>
              <span>{what}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
