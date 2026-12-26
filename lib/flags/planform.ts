import * as React from "react";
import { noSubscribe } from "@/lib/utils";
import { qflag } from "@/lib/flags/query";

/* "Plan your shoot": /contact opens on the sessions, then the form with its photo wall (components/contact/plan-form.tsx;
   Julian picked version 6 of the mock, 2026-12-26). On for everyone: NEXT_PUBLIC_PLANFORM=1 in .env.production. To undo,
   remove it and deploy: the plain form comes back. Without it, `?planform=1` turns this on for one tab. */
const built = () => process.env.NEXT_PUBLIC_PLANFORM === "1";
const on = () => built() || qflag("planform", "1");

/** The flag for rendering. The server and the first paint read the build var alone, so they agree; `?planform=1` shows up after hydration. */
export const usePlanForm = () => React.useSyncExternalStore(noSubscribe, on, built);
