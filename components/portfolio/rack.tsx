"use client";

import * as React from "react";
import { rack } from "@/lib/motion/rack";

/** Runs the opening (lib/motion/rack.ts) on a page a link opened. A page loaded cold has run it already, before React
    was up. Nothing where the pressed photo itself is flying in and becomes this one (page-fly.tsx): it arrives sharp. */
export function Rack({ over }: { over: boolean }) {
  const box = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    const el = box.current;
    // after this commit's other layout effects, page-fly's among them, and before it paints
    queueMicrotask(() => {
      const fig = el?.parentElement;
      if (!el || !fig || "flying" in fig.dataset || fig.style.visibility === "hidden") return;
      rack(el);
    });
  }, []);
  /* An opener runs under the bar: at the top of the page the bar's words are white on the photo's own shade (ds.css,
     `data-ds-over`), in both themes. Scrolled, the bar has its ground back and picks its own ink (nav-ink.ts). */
  React.useLayoutEffect(() => {
    if (!over) return;
    const root = document.documentElement;
    const check = () => root.toggleAttribute("data-ds-over", scrollY < 24);
    check();
    addEventListener("scroll", check, { passive: true });
    return () => {
      removeEventListener("scroll", check);
      root.removeAttribute("data-ds-over");
    };
  }, [over]);
  // innerHTML: what runs before hydration puts its copies in here, and React leaves them alone
  return <span ref={box} className="pj-rack" aria-hidden="true" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "" }} />;
}
