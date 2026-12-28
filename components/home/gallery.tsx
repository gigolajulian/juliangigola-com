"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import type { HomeGalFrame } from "@/lib/home/data";
import { projectHref } from "@/lib/work/project-href";
import { pad } from "@/lib/utils";
import { Icon } from "@/components/site/icon";

/* ds (mock N3): a full-screen gallery on the home, between Commissions and Sessions. One frame edge to edge with
   one mono line. It plays by itself, a new frame every 4 seconds with a hard cut (DESIGN.md: Hard Cut), holds under the
   pointer or keyboard focus and off screen, and stays still for reduced motion. A click or tap steps it.
   On touch there is no hover, so a Pause control holds it; it plays again once the gallery has left the screen.
   Only this frame and the next are in the page, so it costs two photos to start and one a step.
   On touch a swipe left steps on, a swipe right goes back to the frame shown before, as far back as this visit has gone
   (Julian, 2026-12-04). A mostly vertical drag is left to the page's scroll. */
const EVERY = 4000;

export function HomeGallery({ frames }: { frames: HomeGalFrame[] }) {
  const [at, setAt] = React.useState(0);
  const root = React.useRef<HTMLElement>(null);
  const n = frames.length;
  const back = React.useRef(0); // frames stepped past this visit: how far a right swipe can go back
  const step = () => {
    back.current++;
    setAt((i) => (i + 1) % n);
  };
  const prev = () => {
    if (!back.current) return;
    back.current--;
    setAt((i) => (i - 1 + n) % n);
  };
  const from = React.useRef<{ x: number; y: number } | null>(null);
  const swiped = React.useRef(false); // the swipe's own click, if the browser sends one, must not step again
  const swipedAt = React.useRef(0); // the frame a swipe landed on holds a full beat before the next cut
  const [paused, setPaused] = React.useState(false);
  const hold = React.useRef(false);
  React.useEffect(() => void (hold.current = paused), [paused]);

  React.useEffect(() => {
    const el = root.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let seen = false;
    const canHover = matchMedia("(hover: hover)").matches;
    const io = new IntersectionObserver(
      ([e]) => {
        seen = e.intersectionRatio >= 0.5;
        if (!e.intersectionRatio) setPaused(false); // fully off screen: the pause is over
      },
      { threshold: [0, 0.5] },
    );
    io.observe(el);
    const id = setInterval(() => {
      // a tap leaves :hover and focus behind on touch, so there only the Pause holds it
      const held = hold.current || (canHover && el.matches(":hover")) || !!el.querySelector(":focus-visible");
      if (seen && !held && !document.hidden && Date.now() - swipedAt.current >= EVERY) {
        back.current++;
        setAt((i) => (i + 1) % n);
      }
    }, EVERY);
    return () => (clearInterval(id), io.disconnect());
  }, [n]);

  /* While the gallery lies under the site header, the header sits clear on the photo (ds.css, `data-ds-over`). */
  React.useEffect(() => {
    const el = root.current;
    if (!el) return;
    const html = document.documentElement;
    const hdr = () => document.querySelector(".site-hdr")?.getBoundingClientRect().bottom ?? 60;
    const check = () => {
      const r = el.getBoundingClientRect();
      html.toggleAttribute("data-ds-over", r.top < hdr() && r.bottom > hdr());
    };
    check();
    addEventListener("scroll", check, { passive: true, capture: true });
    addEventListener("resize", check);
    return () => (
      removeEventListener("scroll", check, { capture: true }),
      removeEventListener("resize", check),
      html.removeAttribute("data-ds-over")
    );
  }, []);

  if (!n) return null;
  const f = frames[at];
  return (
    <section
      className="ds-gal"
      aria-label="Gallery"
      ref={root}
      onTouchStart={(e) => {
        swiped.current = false;
        from.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      }}
      onTouchEnd={(e) => {
        const o = from.current;
        from.current = null;
        if (!o) return;
        const dx = e.changedTouches[0].clientX - o.x;
        const dy = e.changedTouches[0].clientY - o.y;
        if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return; // a tap, or mostly vertical: the page scrolls
        swiped.current = true;
        swipedAt.current = Date.now();
        if (dx < 0) step();
        else prev();
      }}
      onClickCapture={(e) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.stopPropagation();
      }}
    >
      {[at, (at + 1) % n].map((i, k) => (
        <Image
          key={frames[i].src}
          src={frames[i].src}
          alt={k ? "" : frames[i].name}
          fill
          sizes="(max-width: 599px) 330vw, 100vw"
          style={{ objectFit: "cover", "--x": `${frames[i].x}%`, visibility: k ? "hidden" : undefined } as React.CSSProperties}
        />
      ))}
      <button type="button" className="ds-gal-step" aria-label="Next frame" onClick={step} />
      <button type="button" className="ds-gal-pause lbl" aria-pressed={paused} onClick={() => setPaused((x) => !x)}>
        {paused ? "Play" : "Pause"}
      </button>
      <div className="ds-gal-tk" aria-hidden>
        {frames.map((g, i) => (
          <i key={g.src} data-on={i === at ? "" : undefined} />
        ))}
      </div>
      <p className="ds-gal-cap lbl">
        <span>
          {pad(at + 1)} / {pad(n)} · {f.title}
        </span>
        <Link className="btn fill" href={projectHref(f.slug)}>
          See the project <Icon name="right" />
        </Link>
      </p>
    </section>
  );
}
