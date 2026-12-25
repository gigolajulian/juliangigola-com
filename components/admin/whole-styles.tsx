"use client";

import * as React from "react";
import { sessionGet, sessionSet } from "@/lib/storage";

const KEY = "jg:styles-reload";
const MINUTE = 60_000;

/** A stylesheet that did not load (a deploy removed it, or the network dropped) leaves the desk under the site's header, in Times.
    One reload gets the current files. Only as the page opens, before anything is typed, and once a minute at most, so it never loops. */
export function WholeStyles({ reload = () => location.reload() }: { reload?: () => void }) {
  React.useEffect(() => {
    const check = () => {
      const links = [...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet][data-precedence]")];
      // One answered with a 404 still has a sheet, with no rules in it.
      if (links.every((l) => l.sheet?.cssRules.length) || Date.now() - Number(sessionGet(KEY) ?? 0) < MINUTE) return;
      const now = String(Date.now());
      sessionSet(KEY, now);
      // Storage refused: there is no way to know a reload was tried, so none is.
      if (sessionGet(KEY) === now) reload();
    };
    if (document.readyState === "complete") return check();
    window.addEventListener("load", check);
    return () => window.removeEventListener("load", check);
    // Once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
