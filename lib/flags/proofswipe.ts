import * as React from "react";
import { noSubscribe } from "@/lib/utils";

/* `?proofswipe=1`: the client galleries' swipe and motion pass (components/proofs/frame-swipe.tsx). Off by default until
   Julian has seen the recordings; it rides sessionStorage for the tab, `?proofswipe=0` turns it off again. Stamps
   `data-proofswipe` on <html> so the CSS half follows the same switch. */
export function proofSwipe() {
  try {
    const k = "jg-proofswipe";
    const v = location.search.match(/[?&]proofswipe=([01])/);
    if (v) sessionStorage.setItem(k, v[1]);
    const on = sessionStorage.getItem(k) === "1";
    document.documentElement.toggleAttribute("data-proofswipe", on);
    return on;
  } catch {
    return false;
  }
}

/** The flag for rendering: off on the server and the first paint, read after hydration. */
export const useProofSwipe = () => React.useSyncExternalStore(noSubscribe, proofSwipe, () => false);
