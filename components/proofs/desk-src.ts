"use client";

import * as React from "react";
import { authed } from "@/lib/admin/admin-call";

/* An admin-gated image as an object URL: an <img> cannot send the key. At most SLOTS fetches at once, so a 300-frame
   grid does not open 300 Worker requests in one go. `lazy`: wait until the element is near the screen. */
const SLOTS = 6;
let running = 0;
const waiting: (() => void)[] = [];
const take = () => new Promise<void>((go) => (running < SLOTS ? (running++, go()) : waiting.push(go)));
const give = () => {
  const next = waiting.shift();
  if (next) next();
  else running--;
};

export function useDeskSrc(url: string | undefined, near = true) {
  const [src, setSrc] = React.useState<string>();
  React.useEffect(() => {
    if (!url || !near) return;
    let live = true,
      made: string | undefined;
    // A stuck request gives its slot back after 20 s, so it cannot stall the rest of the grid.
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    void take().then(async () => {
      try {
        if (!live) return;
        timer = setTimeout(() => stop.abort(), 20_000);
        const r = await fetch(url, { headers: authed(), cache: "force-cache", signal: stop.signal });
        const b = r.ok ? await r.blob() : null;
        if (b && live) setSrc((made = URL.createObjectURL(b)));
      } catch {
        // A thumb that fails stays a grey tile.
      } finally {
        clearTimeout(timer);
        give();
      }
    });
    return () => {
      live = false;
      stop.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, near]);
  return src;
}

/** True once the element has come within a screen of the viewport, and stays true. No IntersectionObserver: true at once. */
export function useNear<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = React.useRef<T>(null);
  const [near, setNear] = React.useState(false);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    // No observer (an old browser): load now, from a callback like the observer's.
    if (typeof IntersectionObserver === "undefined") {
      const t = setTimeout(() => setNear(true));
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "100% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return [ref, near];
}
