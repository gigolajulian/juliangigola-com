import * as React from "react";
import { noSubscribe } from "@/lib/utils";

/* The Wall: the lens front end of /portfolio (slice 1, approved 2026-12-19). On by default since 2026-12-20 (Julian).
   `NEXT_PUBLIC_WALL=0` turns it off for everyone; `?wall=0` off for the tab, `?wall` or `?wall=1` back on. */
export const WALL_DEFAULT = process.env.NEXT_PUBLIC_WALL !== "0";

const KEY = "jg-wall";

export function wallOn(): boolean {
  if (typeof location === "undefined") return WALL_DEFAULT;
  const v = location.search.match(/[?&]wall(?:=([01]))?(?:&|$)/);
  try {
    if (v) sessionStorage.setItem(KEY, v[1] === "0" ? "0" : "1");
    const s = sessionStorage.getItem(KEY);
    if (s) return s === "1";
  } catch {}
  return v ? v[1] !== "0" : WALL_DEFAULT;
}

/** The default on the server and the first paint, then the tab's choice. */
export const useWall = () => React.useSyncExternalStore(noSubscribe, wallOn, () => WALL_DEFAULT);
