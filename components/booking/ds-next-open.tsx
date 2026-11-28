"use client";

import { useDs } from "@/lib/flags/ds";
import { useNextOpen } from "@/components/home/next-open";
import type { SessionSlug } from "@/lib/booking/catalog";

/* ds (S1): the next open day under a service page's booking button, the line the home's Sessions screen already
   shows. One slots request a page view, only with the flag on. The line is always in the markup (hidden without
   the flag, ds.css) and holds its height, so the day arriving pushes nothing. */
export function DsNextOpen({ slug }: { slug: SessionSlug }) {
  const ds = useDs();
  const next = useNextOpen(ds ? slug : null);
  return <p className="ds-next lbl mute">{ds && next ? <span>Next open · {next}</span> : null}</p>;
}
