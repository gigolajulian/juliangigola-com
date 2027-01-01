import { localGet, localSet } from "@/lib/storage";

/* Daylight, the Leads desk's next look (components/leads/daylight.tsx): a grey desk, and Today as one line of time in the sky's own
   colors. Off until Julian has seen it on his devices: `/admin/leads?daylight=1` (or 0), or Settings > This device. It sits on the
   desk in color, so with that off it does nothing.
   The desk draws nothing until it is mounted, so reading storage while rendering makes no hydration gap. */
const KEY = "jg-daylight";
export function daylightOn() {
  if (typeof location === "undefined") return false;
  const v = location.search.match(/[?&]daylight=([01])/)?.[1];
  if (v) localSet(KEY, v);
  return (v ?? localGet(KEY)) === "1";
}
export const setDaylight = (on: boolean) => localSet(KEY, on ? "1" : "0");
