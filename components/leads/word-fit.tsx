"use client";

/* Whole-word cuts for the phone's lead rows and the peek card (lead-row.tsx, peek.tsx). Astryx `maxLines` cuts through a word. */

import * as React from "react";

/** The longest start of `text` that `fits`, in whole words, with an ellipsis; all of it when it fits. */
export function cutWords(text: string, fits: (s: string) => boolean): string {
  if (fits(text)) return text;
  const words = text.split(" ");
  const cut = (n: number) => `${words.slice(0, n).join(" ").replace(/[,.;:]$/, "")}…`;
  let lo = 1;
  let hi = words.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fits(cut(mid))) lo = mid;
    else hi = mid - 1;
  }
  return cut(lo);
}

/** `text` in `lines` lines, cut on a whole word. It measures after layout and again when its width changes. */
export function WordFit({ text, lines }: { text: string; lines: 1 | 2 }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [shown, setShown] = React.useState(text);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    const node = el?.firstChild;
    if (!el || !node) return;
    const line = parseFloat(getComputedStyle(el).lineHeight);
    // No layout (jsdom, a hidden page): nothing to measure
    if (!line || !el.clientWidth) return setShown(text);
    const over = () => (lines === 1 ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > line * lines + 1);
    const fits = (s: string) => ((node.nodeValue = s), !over());
    const out = cutWords(text, fits);
    node.nodeValue = out;
    setShown(out);
  }, [text, lines, width]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <span
      ref={ref}
      style={{
        display: "block",
        overflow: "hidden",
        overflowWrap: "anywhere",
        // one line: a single word longer than the line still ends in an ellipsis
        ...(lines === 1 ? { whiteSpace: "nowrap", textOverflow: "ellipsis", overflowWrap: "normal" } : {}),
      }}
    >
      {shown}
    </span>
  );
}
