/** Runs `setup` once the browser is idle (at most `timeout` ms on), so mount work that draws nothing yet
 *  stays out of the first frame's long task (impeccable audit, /portfolio, 2026-12-03). Returns the cleanup,
 *  ready to hand straight back from a `useEffect`. */
export function whenIdle(setup: () => void | (() => void), timeout = 1000): () => void {
  let off: void | (() => void);
  let done = false;
  const run = () => {
    if (!done) off = setup();
  };
  const ric = "requestIdleCallback" in window;
  const id = ric ? requestIdleCallback(run, { timeout }) : window.setTimeout(run, 200);
  return () => {
    done = true;
    if (ric) cancelIdleCallback(id);
    else clearTimeout(id);
    off?.();
  };
}
