"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { MAX_CLICKS, type Beacon } from "@/lib/analytics/beacon";
import { beaconOff, endView, takeEvents } from "@/lib/analytics/track";
import { ownVisit } from "@/lib/analytics/own";
import { takeFresh, touch } from "@/lib/analytics/source";

/* ── click beacon ─────────────────────────────────────────────────
 * Feeds /admin's SEO tab its click and scroll map. Per page view it keeps
 * where presses landed (as fractions of the window) and how far down the
 * page got, and sends that once, when the page is left. No cookie, no id.
 *
 * Off for: frames (the SEO tab shows pages in one), automated browsers,
 * anyone who asks not to be tracked (Global Privacy Control, DNT), and my
 * own browsers (`lib/analytics/own.ts`).
 * The homepage's screens count as pages of their own (`/#sessions`), since
 * each is its own window. Renders nothing.
 *
 * The booking and contact funnel steps (`lib/analytics/track.ts`) ride the
 * same beacon, once per page view.
 * ─────────────────────────────────────────────────────────────── */

const key = () => location.pathname + (location.pathname === "/" ? location.hash : "");

export function ClickBeacon() {
  const pathname = usePathname();

  React.useEffect(() => {
    // Asked first, so opening /admin marks the browser even though the beacon is off there.
    if (ownVisit() || beaconOff()) return;
    // The landing's first touch, taken before any navigation changes the URL.
    touch();

    let page = key();
    let depth = 0;
    let clicks: Beacon["c"] = [];
    let opened = false;
    const device = (): Beacon["dev"] =>
      innerWidth >= 1024 && matchMedia("(pointer: fine)").matches ? "desktop" : innerWidth >= 768 ? "tablet" : "phone";
    const measure = () => {
      const h = document.documentElement.scrollHeight;
      depth = Math.max(depth, h > innerHeight ? Math.min(1, (scrollY + innerHeight) / h) : 1);
    };
    const send = () => {
      const e = takeEvents();
      if (opened && !clicks.length && !e.length) return;
      measure();
      const t = touch();
      const body: Beacon = {
        p: page,
        v: !opened,
        d: Math.round(depth * 100) / 100,
        dev: device(),
        c: clicks,
        ...(e.length ? { e } : {}),
        ...(t ? { s: t.b, ...(t.m ? { um: t.m } : {}), ...(t.c ? { uc: t.c } : {}), ...(takeFresh() ? { ns: 1 as const } : {}) } : {}),
      };
      navigator.sendBeacon("/api/beacon", JSON.stringify(body));
      opened = true;
      clicks = [];
    };

    const press = (e: PointerEvent) => {
      if (clicks.length >= MAX_CLICKS) return;
      const t = (e.target as Element | null)?.closest("a, button, [role=button], input, select, textarea, label, img");
      // `data-private`: a choice that is not for the numbers (a budget). The press counts, its words do not.
      const label = t && !t.closest("[data-private]")
        ? (t.getAttribute("aria-label") || (t as HTMLImageElement).alt || t.textContent || t.tagName).replace(/\s+/g, " ").trim()
        : "";
      const r = (n: number) => Math.round(n * 1000) / 1000;
      clicks.push([r(e.clientX / innerWidth), r((e.clientY + scrollY) / innerHeight), label.slice(0, 40)]);
    };
    // A screen change on the homepage is a hash change, not a navigation.
    const moved = () => {
      if (key() === page) return;
      send();
      endView();
      page = key();
      opened = false;
      depth = 0;
    };
    let frame = 0;
    const scrolled = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), measure()));
    };
    const hidden = () => document.visibilityState === "hidden" && send();

    addEventListener("pointerdown", press, { passive: true, capture: true });
    addEventListener("scroll", scrolled, { passive: true });
    addEventListener("hashchange", moved);
    addEventListener("pagehide", send);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      // A client navigation: this page view ends here.
      send();
      endView();
      removeEventListener("pointerdown", press, { capture: true });
      removeEventListener("scroll", scrolled);
      removeEventListener("hashchange", moved);
      removeEventListener("pagehide", send);
      document.removeEventListener("visibilitychange", hidden);
      cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return null;
}
