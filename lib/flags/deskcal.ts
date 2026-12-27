import { sessionGet, sessionSet } from "@/lib/storage";

/* The Leads desk's new Calendar page (components/leads/desk-calendar): day, week and month, blocking by drag, weekly hours
   on the same grid. On since 2026-12-26: `/admin/leads?deskcal=0` goes back to the old page for the tab, `?deskcal=1` on again.
   The desk draws nothing until it is mounted, so reading the address while rendering makes no hydration gap. */
export function deskCalOn() {
  if (typeof location === "undefined") return false;
  const k = "jg-deskcal";
  const v = location.search.match(/[?&]deskcal=([01])/)?.[1];
  if (v) sessionSet(k, v);
  return (v ?? sessionGet(k)) !== "0";
}
