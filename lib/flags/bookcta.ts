import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* The sticky "Book a session" bar on /portfolio and the project pages (components/portfolio/book-cta.tsx). Off by default:
   with it off nothing of it renders. On for one tab at `?bookcta=1`, or for everyone where the build sets NEXT_PUBLIC_BOOKCTA=1. */
const built = () => process.env.NEXT_PUBLIC_BOOKCTA === "1";

/** Whether this tab shows the bar (client only: the query string is read here). */
export const bookCtaOn = () => built() || qflag("bookcta", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree; `?bookcta=1` shows up after hydration. */
export const useBookCta = () => React.useSyncExternalStore(noSubscribe, bookCtaOn, built);
