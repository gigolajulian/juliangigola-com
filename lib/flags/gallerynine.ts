import * as React from "react";
import { sessionGet, sessionSet } from "@/lib/storage";
import { noSubscribe } from "@/lib/utils";

/* The client galleries' nine changes (Julian, 2026-12-22: "Build all nine"). On for everyone since his "Take it
   live" (2026-12-23); `?gallerynine=0` shows the gallery from before for the tab, `?gallerynine=1` brings them back. Presentation only:
   nothing the server checks or sends depends on it. Every style sits under `.proof[data-nine]` (gallery-nine.css). */
export function galleryNine() {
  const k = "jg-gallerynine";
  const v = location.search.match(/[?&]gallerynine=([01])/)?.[1];
  if (v) sessionSet(k, v);
  return (v ?? sessionGet(k)) !== "0";
}

/** The flag for rendering: on for the server and the first paint, the tab's own choice read after hydration. */
export const useGalleryNine = () => React.useSyncExternalStore(noSubscribe, galleryNine, () => true);
