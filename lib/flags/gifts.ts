import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* "Give a session" (gift codes). Off by default: with it off nothing of it renders. It is on where the build sets
   NEXT_PUBLIC_GIFTS=1, or for one tab at `?gifts=1` (a test-mode look before the build flag moves). The server has its
   own switch (`giftsOn` in lib/booking/gift.ts); this one only decides whether the pages show it. */
const built = () => process.env.NEXT_PUBLIC_GIFTS === "1";

/** Whether this tab shows the gift pieces (client only: the query string is read here). */
export const giftsOn = () => built() || qflag("gifts", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree; `?gifts=1` shows up after hydration. */
export const useGifts = () => React.useSyncExternalStore(noSubscribe, giftsOn, built);
