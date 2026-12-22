import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* The portfolio index (components/portfolio/work-list.tsx): /portfolio's grid as a table of contents, No., Project,
   Type, Frames, the photo on hover or tap (Julian, 2026-12-22, from the editorial rules mock). Off by default: with it
   off the grid renders as live. On for one tab at `?pfindex=1`, or for everyone where the build sets NEXT_PUBLIC_PFINDEX=1. */
const built = () => process.env.NEXT_PUBLIC_PFINDEX === "1";

/** Whether this tab shows the index (client only: the query string is read here). */
export const pfIndexOn = () => built() || qflag("pfindex", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree; `?pfindex=1` shows up after hydration. */
export const usePfIndex = () => React.useSyncExternalStore(noSubscribe, pfIndexOn, built);
