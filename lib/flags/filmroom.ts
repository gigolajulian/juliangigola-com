import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* The film room (components/portfolio/film-room.tsx): /portfolio/video as a screening room, the page going black while a
   film plays (Julian's pick A, 2026-12-22, from the Film room mock). Off by default: with it off the page renders as live.
   On for one tab at `?filmroom=1`, or for everyone where the build sets NEXT_PUBLIC_FILMROOM=1. */
const built = () => process.env.NEXT_PUBLIC_FILMROOM === "1";
/** Whether this tab shows the room (client only: the query string is read here). */
export const filmRoomOn = () => built() || qflag("filmroom", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree; `?filmroom=1` shows up after hydration. */
export const useFilmRoom = () => React.useSyncExternalStore(noSubscribe, filmRoomOn, built);
