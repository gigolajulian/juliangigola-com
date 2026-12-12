import * as React from "react";
import { noSubscribe } from "@/lib/utils";

/* The client galleries' swipe and motion pass (components/proofs/frame-swipe.tsx). On by default (Julian, 2026-12-12,
   after the recordings); `?proofswipe=0` turns it off for the tab, `?proofswipe=1` on again. Stamps `data-proofswipe` on
   <html> so the CSS half follows the same switch. */
export function proofSwipe() {
  try {
    const k = "jg-proofswipe";
    const v = location.search.match(/[?&]proofswipe=([01])/);
    if (v) sessionStorage.setItem(k, v[1]);
    const on = sessionStorage.getItem(k) !== "0";
    document.documentElement.toggleAttribute("data-proofswipe", on);
    return on;
  } catch {
    return false;
  }
}

/** The flag for rendering: off on the server and the first paint, read after hydration. */
export const useProofSwipe = () => React.useSyncExternalStore(noSubscribe, proofSwipe, () => false);
