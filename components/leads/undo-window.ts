import * as React from "react";

/** One undo window for every send in the desk. */
export const UNDO_S = 20;
/** A send window that ends this late (the page was asleep) sends nothing. */
export const LATE_MS = (UNDO_S + 5) * 1000;

/** The 20 s before a send. `left` counts down, null when none runs. `start(go)` runs `go` at its end; `stop`, leaving the page, or a
    page that slept through it (`late` hears of that) runs nothing. */
export function useUndoWindow(late: (say: string) => void) {
  const [left, setLeft] = React.useState<number | null>(null);
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = React.useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setLeft(null);
  }, []);
  React.useEffect(() => stop, [stop]);
  const start = (go: () => void) => {
    if (timer.current) return;
    const began = Date.now();
    setLeft(UNDO_S);
    timer.current = setInterval(() => {
      const gone = Date.now() - began;
      if (gone < UNDO_S * 1000) return setLeft(Math.ceil((UNDO_S * 1000 - gone) / 1000));
      stop();
      if (gone > LATE_MS) return late(`Not sent: the app was away during the ${UNDO_S} s. Send again if you still want it.`);
      go();
    }, 250);
  };
  return { left, start, stop };
}
