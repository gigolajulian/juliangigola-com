import { localGet, localRemove, localSet } from "@/lib/storage";

/* ── my own visits ────────────────────────────────────────────────
 * The visitor counts leave out the browsers that run the site. Opening
 * /admin (behind Cloudflare Access, so never a visitor) marks a browser;
 * `?count=off` on any page marks one that never opens /admin (a test phone,
 * the Mac), and `?count=on` counts it again. The mark is one localStorage
 * key, never sent anywhere.
 * shortcut: Safari drops it after 7 days of use without a visit here; a
 * cookie the server sets would last, if that turns out to matter.
 *
 * Only the counts ask this. `beaconOff` (`track.ts`) stays the answer for the
 * booking form's own beacon, so a test booking behaves as a visitor's does.
 * ─────────────────────────────────────────────────────────────── */

const KEY = "jg-own";

/** Reads the page's address for either way of marking this browser, then says whether it is marked. */
export function ownVisit(): boolean {
  const q = new URLSearchParams(location.search).get("count");
  if (q === "on") localRemove(KEY);
  else if (q === "off" || /^\/admin(\/|$)/.test(location.pathname)) localSet(KEY, "1");
  return localGet(KEY) === "1";
}
