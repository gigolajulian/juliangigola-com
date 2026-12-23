import * as React from "react";

/** The draft through a reload (a phone's theme flip reloads the page): kept in the tab on the way out, given back
 *  only when this load is that reload, and never after Sent. */
export function useDraft<T>(key: string, value: T, restore: (d: T) => void, sent: boolean) {
  const last = React.useRef(value);
  React.useEffect(() => {
    last.current = value;
  });
  React.useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      // kept, not taken, on a reload: the form can mount twice in one load
      if (raw && nav?.type === "reload") restore(JSON.parse(raw));
      else sessionStorage.removeItem(key);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);
  React.useEffect(() => {
    const save = () => {
      try {
        if (sent) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(last.current));
      } catch {}
    };
    addEventListener("pagehide", save);
    return () => removeEventListener("pagehide", save);
  }, [key, sent]);
}
