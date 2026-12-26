import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* The homepage's Sessions as five titles in two groups, beside one photo (components/home/session-titles.tsx; Julian
   approved version 9 of the mock, 2026-12-26). Off by default: with it off the section renders as live. On for one tab at
   `?homesessions=1`, or for everyone where the build sets NEXT_PUBLIC_HOMESESSIONS=1. */
const built = () => process.env.NEXT_PUBLIC_HOMESESSIONS === "1";
const on = () => built() || qflag("homesessions", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree. */
export const useHomeSessions = () => React.useSyncExternalStore(noSubscribe, on, built);
