import * as React from "react";
import { noSubscribe } from "@/lib/utils";

/* `data-ds` on <html>: the design system (Julian's approved mock, 2026-11-28). On for everyone since 2026-11-28;
   `?ds=0` turns it off for the tab, `?ds` or `?ds=1` on again. Every visible rule sits in app/styles/ds.css
   under `html[data-ds]`.
   Rollback for everyone: `NEXT_PUBLIC_DS=0` in .env.production, then a deploy. */
export const DS_DEFAULT = process.env.NEXT_PUBLIC_DS !== "0";

/* The URL is read before storage and the attribute is set outside the try, so a tab whose storage throws still gets the default and `?ds=0`. */
export const DS_HEAD = `(function(){var on=${DS_DEFAULT},v=location.search.match(/[?&]ds(?:=([01]))?(?:&|$)/);if(v)on=v[1]!=="0";try{var k="jg-ds";if(v)sessionStorage.setItem(k,on?"1":"0");else{var s=sessionStorage.getItem(k);if(s)on=s==="1"}}catch(e){}if(on)document.documentElement.dataset.ds=""})()`;

/** DS_HEAD as a function, for a tree the head script never ran in (the 404 in Next's client-rendered error shell). Keep the two in step. */
export const applyDs = () => {
  let on = DS_DEFAULT;
  const v = location.search.match(/[?&]ds(?:=([01]))?(?:&|$)/);
  if (v) on = v[1] !== "0";
  try {
    if (v) sessionStorage.setItem("jg-ds", on ? "1" : "0");
    else {
      const s = sessionStorage.getItem("jg-ds");
      if (s) on = s === "1";
    }
  } catch {}
  if (on) document.documentElement.dataset.ds = "";
};

/** Whether the tab has the design system on. On the server: the default. */
export const dsOn = () => (typeof document === "undefined" ? DS_DEFAULT : "ds" in document.documentElement.dataset);

/** The flag for rendering: the default on the server and the first paint, so the page arrives already in the system. */
export const useDs = () => React.useSyncExternalStore(noSubscribe, dsOn, () => DS_DEFAULT);
