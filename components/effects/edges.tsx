"use client";

import * as React from "react";
import type { RowKind } from "@/components/effects/lens-edges";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A row whose left and right edge bend and smear like the edge of a lens (components/effects/lens-edges.ts). The row is the
    only child. Without WebGL, or with reduced motion, it is the row as it was. */
export function LensEdges({ kind, children }: { kind: RowKind; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const wrap = ref.current;
    const row = wrap?.firstElementChild as HTMLElement | null;
    if (!wrap || !row || still()) return;
    let gone = false;
    let off: (() => void) | undefined;
    const near = new IntersectionObserver(
      (all) => {
        if (!all.at(-1)!.isIntersecting) return;
        near.disconnect();
        void import("@/components/effects/lens-edges").then(
          (m) => {
            if (!gone) off = m.edgeRow(wrap, row, kind);
          },
          () => {},
        );
      },
      { rootMargin: "400px" },
    );
    near.observe(row);
    return () => {
      gone = true;
      near.disconnect();
      off?.();
    };
  }, [kind]);
  return (
    <div className="le" ref={ref}>
      {children}
    </div>
  );
}

/** The same at the sides of the photo viewer, while its track moves. */
export function useLensStage(track: React.RefObject<HTMLElement | null>, open: boolean) {
  React.useEffect(() => {
    if (!open || still()) return;
    let gone = false;
    let off: (() => void) | undefined;
    void import("@/components/effects/lens-edges").then(
      (m) => {
        if (!gone && track.current) off = m.edgeStage(track.current);
      },
      () => {},
    );
    return () => {
      gone = true;
      off?.();
    };
  }, [track, open]);
}
