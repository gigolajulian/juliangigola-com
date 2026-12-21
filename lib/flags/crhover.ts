import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* The credit hover card on project pages (components/portfolio/credits-hover.tsx). Off by default: with it off the
   credits render as live. On for one tab at `?crhover=1`, or for everyone where the build sets NEXT_PUBLIC_CRHOVER=1. */
const built = () => process.env.NEXT_PUBLIC_CRHOVER === "1";

/** Whether this tab shows the card (client only: the query string is read here). */
export const crHoverOn = () => built() || qflag("crhover", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree; `?crhover=1` shows up after hydration. */
export const useCrHover = () => React.useSyncExternalStore(noSubscribe, crHoverOn, built);
