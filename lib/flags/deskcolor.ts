import { localGet, localSet } from "@/lib/storage";

/* The Leads desk in color (components/leads/color.tsx): one gradient per tab, square lead cards colored by stage that lean to the
   mouse, and Today as the people waiting. On for every device since 2026-12-26 (Julian); Settings > This device turns it off
   for one, and `/admin/leads?deskcolor=0` (or 1) does the same from the address.
   Rollback for every device that has not picked: `NEXT_PUBLIC_DESKCOLOR=0` in .env.production, then a deploy.
   The desk draws nothing until it is mounted, so reading storage while rendering makes no hydration gap. */
const KEY = "jg-deskcolor";
const ON = process.env.NEXT_PUBLIC_DESKCOLOR !== "0";
export function deskColorOn() {
  if (typeof location === "undefined") return ON;
  const v = location.search.match(/[?&]deskcolor=([01])/)?.[1];
  if (v) localSet(KEY, v);
  const kept = v ?? localGet(KEY);
  return kept === null ? ON : kept === "1";
}
export const setDeskColor = (on: boolean) => localSet(KEY, on ? "1" : "0");
