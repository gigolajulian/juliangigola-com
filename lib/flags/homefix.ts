import * as React from "react";
import { noSubscribe } from "@/lib/utils";

/* `data-homefix` on <html>: the home scroll fixes (ink check cost, footer still swap, first-screen tiles, idle engine,
   hero lag, wall repeats). Off by default; `?homefix=1` turns it on for the tab, `?homefix=0` off again. */
export const HOMEFIX_HEAD = `(function(){try{var k="jg-homefix",v=location.search.match(/[?&]homefix(?:=([01]))?(?:&|$)/);if(v)sessionStorage.setItem(k,v[1]==="0"?"0":"1");if(sessionStorage.getItem(k)==="1")document.documentElement.dataset.homefix=""}catch(e){}})()`;

/** Whether the tab has the home fixes on (client only). */
export const homefix = () => typeof document !== "undefined" && "homefix" in document.documentElement.dataset;

/** The flag for rendering: false on the server and the first paint, so the markup matches with the flag off. */
export const useHomefix = () => React.useSyncExternalStore(noSubscribe, homefix, () => false);
