import { ownVisit } from "@/lib/analytics/own";
import { MAX_EVENTS, type Beacon, type FunnelEvent } from "@/lib/analytics/beacon";

/* ── funnel events ────────────────────────────────────────────────
 * `track("book", slug)` queues a funnel step on the page view's beacon
 * (`components/analytics/click-beacon.tsx` sends it when the page is left).
 * Each step counts once per page view; the beacon ends the view with
 * `endView`. Nothing is queued where the beacon itself is off, or on my own browsers (`own.ts`).
 * ─────────────────────────────────────────────────────────────── */

/** Where the beacon stays off: frames, automated browsers, Global Privacy Control, DNT, /admin and /api. */
export const beaconOff = () =>
  window.top !== window ||
  !!navigator.webdriver ||
  !!navigator.globalPrivacyControl ||
  navigator.doNotTrack === "1" ||
  /^\/(admin|api)(\/|$)/.test(location.pathname);

const seen = new Set<FunnelEvent>();
let queue: NonNullable<Beacon["e"]> = [];

export function track(name: FunnelEvent, slug = "") {
  if (typeof window === "undefined" || seen.has(name) || beaconOff() || ownVisit()) return;
  seen.add(name);
  queue.push([name, slug]);
}

/** The steps queued so far, for the beacon about to go out. */
export const takeEvents = () => {
  const out = queue.slice(0, MAX_EVENTS);
  queue = queue.slice(MAX_EVENTS);
  return out;
};

/** The page view ended: its steps may count again on the next one. */
export const endView = () => seen.clear();
