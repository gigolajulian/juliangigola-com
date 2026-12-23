import * as React from "react";

const left = new Map<string, unknown>();

/** The draft through a reload (a phone's theme flip reloads the page): kept in the tab on the way out, given back
 *  only when this load is that reload, and never after Sent. `stay` also keeps it for a visitor who goes to another page
 *  of the site and comes back, and then that newer draft is the one they get. */
export function useDraft<T>(key: string, value: T, restore: (d: T) => void, sent: boolean, stay = false) {
  const last = React.useRef(value);
  React.useEffect(() => {
    last.current = value;
  });
  React.useEffect(() => {
    const here = location.pathname + key;
    if (stay && left.has(here)) {
      const back = left.get(here) as T | undefined;
      if (back === undefined) return;
      last.current = back;
      return restore(back);
    }
    try {
      const raw = sessionStorage.getItem(key);
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      // kept, not taken, on a reload: the form can mount twice in one load
      if (raw && nav?.type === "reload") {
        last.current = JSON.parse(raw);
        restore(last.current);
      } else sessionStorage.removeItem(key);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);
  const over = React.useRef(sent);
  React.useEffect(() => {
    over.current = sent;
  }, [sent]);
  React.useEffect(() => {
    if (!stay) return;
    const here = location.pathname + key;
    return () => {
      // after Sent an empty place, so an older draft from before a reload does not come back either
      left.set(here, over.current ? undefined : last.current);
    };
  }, [key, stay]);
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
