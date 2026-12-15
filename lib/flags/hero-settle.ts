import { qflag } from "./query";

/* Hero settle, lite: at the end of the home intro the captions' tone pass ran about ten times in a row (17 to 51 hit tests and two
   whole-page restyles each, 57 to 66ms tasks), because every wall animation retoned as it finished. With this on the tone is read once
   after the last of them lands. On by default since Julian's "turn it on 2294" (2026-12-15). Off: `?settle=0` for a tab, or
   NEXT_PUBLIC_HERO_SETTLE_LITE=0 at build. */
export const heroSettleLite = (): boolean => process.env.NEXT_PUBLIC_HERO_SETTLE_LITE !== "0" && !qflag("settle", "0");
