"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { sessionJson, sessionSet } from "@/lib/storage";
import { touch } from "@/lib/analytics/source";

/* ── the visit trail ──────────────────────────────────────────────
 * An inquiry says where its sender came from and
 * what they read first, without asking them. Where they landed (with
 * the referrer and any utm_ tags) and the last pages and screens they
 * opened, kept for this tab only (sessionStorage) and sent with the
 * form (`components/enquiry/flow.tsx`, `trailContext`). Nothing leaves the browser
 * unless they send an inquiry.
 * ─────────────────────────────────────────────────────────────── */

const KEEP = 12;

const write = (key: string, value: unknown) => sessionSet(key, JSON.stringify(value));

export function VisitTrail() {
  const pathname = usePathname();
  React.useEffect(() => {
    // The session's first touch (`lib/analytics/source.ts`), taken on landing like the trail below.
    touch();
    if (!sessionJson("jg-landing")) {
      const q = new URLSearchParams(location.search);
      const utm = [...q]
        .filter(([k]) => k.startsWith("utm_"))
        .map(([k, v]) => `${k.slice(4)}=${v}`)
        .join(" ");
      write("jg-landing", { path: location.pathname + location.hash, referrer: document.referrer, utm });
    }
    const note = () => {
      const here = location.pathname + location.hash;
      const trail = sessionJson<string[]>("jg-trail") ?? [];
      if (trail[trail.length - 1] !== here) write("jg-trail", [...trail, here].slice(-KEEP));
    };
    note();
    window.addEventListener("hashchange", note);
    return () => window.removeEventListener("hashchange", note);
  }, [pathname]);
  return null;
}

/** What goes with an inquiry: the page it was sent from, where the visit
    began, the trail, and the kind of device. */
export function trailContext(): string {
  // Do Not Track or Global Privacy Control: nothing of the visit goes (privacy.tsx says so).
  if (navigator.doNotTrack === "1" || navigator.globalPrivacyControl) return "";
  const device = matchMedia("(max-width: 39.99rem)").matches ? "phone" : matchMedia("(pointer: coarse)").matches ? "tablet" : "desktop";
  return JSON.stringify({
    page: location.pathname + location.hash,
    src: touch()?.b,
    ...(sessionJson<object>("jg-landing") ?? {}),
    trail: sessionJson<string[]>("jg-trail") ?? [],
    device,
  });
}
