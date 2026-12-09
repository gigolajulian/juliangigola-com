import * as React from "react";
import { noSubscribe } from "@/lib/utils";

/* `data-homefix` on <html>: the home scroll fixes (ink check cost, footer still swap, first-screen tiles, idle engine,
   hero lag, wall repeats). On by default (Julian, 2026-12-08); `?homefix=0` turns it off for the tab, `?homefix=1` on again. */
export const HOMEFIX_HEAD = `(function(){try{var k="jg-homefix",v=location.search.match(/[?&]homefix(?:=([01]))?(?:&|$)/);if(v)sessionStorage.setItem(k,v[1]==="0"?"0":"1");if(sessionStorage.getItem(k)!=="0")document.documentElement.dataset.homefix=""}catch(e){}})()`;

/** Whether the tab has the home fixes on (client only). */
export const homefix = () => typeof document !== "undefined" && "homefix" in document.documentElement.dataset;

/** The flag for rendering: on (the default) on the server and the first paint, so the page arrives with it. At false the
    wide screens' side columns changed photos at hydration (2026-12-09); `?homefix=0` now re-renders after hydration instead. */
export const useHomefix = () => React.useSyncExternalStore(noSubscribe, homefix, () => true);

/** `?homefix`: the idle wall's next step, in bursts: the wait before the following flip (1.2 to 3.4s), and whether this flip
    turns a second card 300ms later (about one in four). `r` is Math.random, passed in for the tests. */
export function idleStep(r: () => number) {
  return { gap: 1200 + r() * 2200, pair: r() < 0.25 };
}
