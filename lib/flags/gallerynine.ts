import * as React from "react";
import { sessionGet, sessionSet } from "@/lib/storage";
import { noSubscribe } from "@/lib/utils";

/* The client galleries' nine changes (Julian, 2026-12-22: "Build all nine"). Off by default: `?gallerynine=1` turns
   them on for the tab, `?gallerynine=0` off again, so they can be tried on one test gallery. Presentation only:
   nothing the server checks or sends depends on it. Every style sits under `.proof[data-nine]` (gallery-nine.css). */
export function galleryNine() {
  const k = "jg-gallerynine";
  const v = location.search.match(/[?&]gallerynine=([01])/)?.[1];
  if (v) sessionSet(k, v);
  return (v ?? sessionGet(k)) === "1";
}

/** The flag for rendering: off on the server and the first paint, read after hydration. */
export const useGalleryNine = () => React.useSyncExternalStore(noSubscribe, galleryNine, () => false);
