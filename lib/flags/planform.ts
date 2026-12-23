import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* "Plan your shoot": the photo wall inside /contact's form (components/contact/plan-form.tsx; Julian picked version 4 of
   the mock, one fill-in sentence, 2026-12-23). On for everyone since Julian's yes, 2026-12-23:
   NEXT_PUBLIC_PLANFORM=1 in .env.production. Without it the plain form renders, and `?planform=1` turns this on for one tab. */
const built = () => process.env.NEXT_PUBLIC_PLANFORM === "1";
const on = () => built() || qflag("planform", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree; `?planform=1` shows up after hydration. */
export const usePlanForm = () => React.useSyncExternalStore(noSubscribe, on, built);
