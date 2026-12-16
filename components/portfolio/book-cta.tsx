"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useBookCta } from "@/lib/flags/bookcta";
import { noSubscribe } from "@/lib/utils";

/* The sticky "Book a session" bar on /portfolio and the project pages, behind `?bookcta=1` (lib/flags/bookcta.ts).
   Mounted on <body>, like the service page's bar: <main> carries a transform, which would pin a fixed box to the page's
   bottom instead of the screen's. It steps out while the footer is on screen. `line` is computed on the server (lib/booking/cta-line.ts). */
export function BookCta({ line }: { line: string }) {
  const flag = useBookCta();
  const here = React.useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const ref = React.useRef<HTMLDivElement>(null);
  const on = flag && here;
  React.useEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    // the footer is rendered by the layout and by the portfolio index itself, and a project's Next band is a link: any of them on screen hides the bar
    const feet = [...document.querySelectorAll(".v4f, #p-project .pj-next")];
    const seen = new Set<Element>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (e.isIntersecting) seen.add(e.target);
        else seen.delete(e.target);
      }
      el.toggleAttribute("data-on", !seen.size);
    });
    feet.forEach((f) => io.observe(f));
    el.toggleAttribute("data-on", true);
    return () => io.disconnect();
  }, [on]);
  if (!on) return null;
  return createPortal(
    <div className="v3 contents">
      <div className="bk-cta" ref={ref}>
        <Link className="btn fill" href="/book?utm_source=site&utm_medium=portfolio-cta" prefetch={false}>
          Book a session
        </Link>
        <p className="lbl mute">{line}</p>
      </div>
    </div>,
    document.body,
  );
}
