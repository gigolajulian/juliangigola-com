import { notFound } from "next/navigation";
import { framesOf, renderCard } from "@/lib/og/card";
import { guidePage } from "@/lib/booking/service-pages";
import { FEATURED } from "@/lib/work/work";

/** The card of a guide page (`GUIDE_PAGES`): its name over its own picks, else its tiles. */
export async function guideCard(slug: string, byline: string) {
  const page = guidePage(slug);
  if (!page) notFound();
  const frames = page.picks?.length ? await framesOf(page.picks) : page.tiles.map((t) => t.frame);
  return renderCard({ kicker: "Guide", title: page.name, byline, frames, spare: FEATURED.map((p) => p.images[0]) });
}
