"use client";

import * as React from "react";

/** The copyright year, as the visitor's own clock has it. The page may have been built last year, or on a server already in
    next year (UTC), so its HTML can disagree: React keeps that text, and the effect puts the right year in. */
export function Year() {
  const el = React.useRef<HTMLSpanElement>(null);
  const year = String(new Date().getFullYear());
  React.useEffect(() => {
    if (el.current && el.current.textContent !== year) el.current.textContent = year;
  }, [year]);
  return (
    <span ref={el} suppressHydrationWarning>
      {year}
    </span>
  );
}
