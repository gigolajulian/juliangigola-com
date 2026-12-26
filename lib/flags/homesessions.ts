import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* The homepage's Sessions as five titles in two groups, beside one photo (components/home/session-titles.tsx; Julian
   approved version 9 of the mock, 2026-12-26). On for everyone: NEXT_PUBLIC_HOMESESSIONS=1 in .env.production. To undo, remove it
   and deploy: the four-row list comes back. Without it, `?homesessions=1` turns this on for one tab. */
const built = () => process.env.NEXT_PUBLIC_HOMESESSIONS === "1";
const on = () => built() || qflag("homesessions", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree. */
export const useHomeSessions = () => React.useSyncExternalStore(noSubscribe, on, built);
