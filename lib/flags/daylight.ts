import { localGet, localSet } from "@/lib/storage";

/* Daylight, the Leads desk's look (components/leads/daylight.tsx): a grey desk, and Today and Leads as one line of time in the sky's
   own colors. On for every device since 2027-01-01 (Julian); Settings > This device turns it off for one, and
   `/admin/leads?daylight=0` (or 1) does the same from the address. It sits on the desk in color, so with that off it does nothing.
   Rollback for every device that has not picked: `NEXT_PUBLIC_DAYLIGHT=0` in .env.production, then a deploy.
   The desk draws nothing until it is mounted, so reading storage while rendering makes no hydration gap. */
const KEY = "jg-daylight";
const ON = process.env.NEXT_PUBLIC_DAYLIGHT !== "0";
export function daylightOn() {
  if (typeof location === "undefined") return ON;
  const v = location.search.match(/[?&]daylight=([01])/)?.[1];
  if (v) localSet(KEY, v);
  const kept = v ?? localGet(KEY);
  return kept === null ? ON : kept === "1";
}
export const setDaylight = (on: boolean) => localSet(KEY, on ? "1" : "0");
