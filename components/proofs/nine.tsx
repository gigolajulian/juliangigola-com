"use client";

import * as React from "react";
import { rowBoxes } from "@/lib/proofs/rows";

/* ── the client gallery's nine changes, the parts of their own (off with `?gallerynine=0`, lib/flags/gallerynine.ts) ──
 * Rows with no holes, the look line that stays in view, and the viewer's strip of neighbors. Used by gallery.tsx.
 * ─────────────────────────────────────────────────────────────── */

type Size = { w?: number; h?: number };

/** Photos in rows that fill the width (lib/proofs/rows.ts). It measures itself; the cells stay siblings, so a resize never reloads one. */
export function Rows<T extends Size>({
  items,
  target,
  scale = 1,
  children,
}: {
  items: T[];
  target?: number;
  /** Smaller or larger rows than the grid's. */
  scale?: number;
  children: (item: T, box: React.CSSProperties, k: number) => React.ReactNode;
}) {
  const el = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    // Whole pixels, rounded down: `clientWidth` rounds up on a 392.7px phone, and every full row would wrap.
    const read = () => setWidth(Math.floor(el.current?.getBoundingClientRect().width ?? 0));
    read();
    if (typeof ResizeObserver === "undefined") return; // jsdom
    const ro = new ResizeObserver(read);
    ro.observe(el.current!);
    return () => ro.disconnect();
  }, []);
  const phone = width < 513;
  const goal = target ?? scale * (phone ? 250 : width < 992 ? 300 : 380);
  const boxes = React.useMemo(() => rowBoxes(items, width || 1000, goal, 4, phone ? 1.6 : 1.35), [items, width, goal, phone]);
  return (
    <div ref={el} className="g9-rows">
      {items.map((x, k) => children(x, { width: boxes[k].w, height: boxes[k].h, marginRight: boxes[k].rest || undefined }, k))}
    </div>
  );
}

const still = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

/** The look's name line, held under the header while its photos pass, with a jump to every other look. */
export function LookBar({ at, count, size, picked }: { at: number; count: number; size: number; picked: number }) {
  const jump = (k: number) => {
    const to = document.querySelector<HTMLElement>(`[data-look="${k}"]`);
    to?.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" });
    // The keyboard goes with the page, not back to the look it left.
    to?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
  };
  // Many looks on a phone run past the edge: this one starts in sight.
  const here = React.useCallback((b: HTMLButtonElement | null) => {
    if (b?.parentElement) b.parentElement.scrollLeft = b.offsetLeft - b.parentElement.clientWidth / 2 + b.offsetWidth / 2;
  }, []);
  return (
    <div className="g9-look">
      <nav aria-label={`Look ${at + 1} of ${count}, go to another`}>
        <span className="g9-w" aria-hidden="true">
          Look
        </span>
        {Array.from({ length: count }, (_, k) => (
          <button
            key={k}
            ref={k === at ? here : undefined}
            type="button"
            aria-label={`Look ${k + 1}`}
            aria-current={k === at || undefined}
            onClick={() => jump(k)}
          >
            {k + 1}
          </button>
        ))}
      </nav>
      <span className="g9-l">
        {size} {size === 1 ? "frame" : "frames"} · {picked} picked
      </span>
      {/* A phone has room for the numbers alone, as Selects writes them. */}
      <span className="g9-s">
        {picked} of {size}
      </span>
    </div>
  );
}

/** The rest of the look along the bottom of the viewer; a line under the picked ones. */
export function Strip({
  frames,
  from,
  to,
  open,
  selects,
  thumb,
  onOpen,
}: {
  frames: ({ id: string } & Size)[];
  /** The look: frames `from` up to, not including, `to`. */
  from: number;
  to: number;
  open: number;
  selects: string[];
  thumb: (id: string) => string;
  onOpen: (i: number) => void;
}) {
  const el = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const b = el.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el.current && b) el.current.scrollLeft = b.offsetLeft - el.current.clientWidth / 2 + b.offsetWidth / 2;
  }, [open]);
  return (
    <div className="g9-strip" ref={el} role="group" aria-label="Frames in this look">
      {frames.slice(from, to).map((f, k) => {
        const i = from + k;
        const on = selects.includes(f.id);
        return (
          <button
            key={f.id}
            type="button"
            aria-label={`Frame ${i + 1}${on ? ", picked" : ""}`}
            aria-current={i === open || undefined}
            onClick={() => onOpen(i)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- private frame, the grid's own copy */}
            <img src={thumb(f.id)} alt="" loading="lazy" draggable={false} style={{ aspectRatio: f.w && f.h ? `${f.w}/${f.h}` : "2/3" }} />
            {on ? <i /> : null}
          </button>
        );
      })}
    </div>
  );
}
