import { localGet, localSet } from "@/lib/storage";

/* The Leads desk in color (components/leads/color.tsx): one gradient per tab, square lead cards colored by stage that lean to the
   mouse, and Today as the people waiting. Off by default and kept per device: Settings > This device has the switch, and
   `/admin/leads?deskcolor=1` (or 0) does the same from the address.
   The desk draws nothing until it is mounted, so reading storage while rendering makes no hydration gap. */
const KEY = "jg-deskcolor";
export function deskColorOn() {
  if (typeof location === "undefined") return false;
  const v = location.search.match(/[?&]deskcolor=([01])/)?.[1];
  if (v) localSet(KEY, v);
  return (v ?? localGet(KEY)) === "1";
}
export const setDeskColor = (on: boolean) => localSet(KEY, on ? "1" : "0");
