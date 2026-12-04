import { notFound } from "next/navigation";
import { CARD_SIZE, CARD_TYPE, framesOf, renderCard } from "@/lib/og/card";
import { CAMPUS_GUIDES, campusGuide } from "@/lib/graduation/campus-guides";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Julian Gigola";

export function generateStaticParams() {
  return CAMPUS_GUIDES.map((c) => ({ campus: c.slug }));
}

/* The campus in a word over the guide's own photo row. */
export default async function Image({ params }: { params: Promise<{ campus: string }> }) {
  const c = campusGuide((await params).campus);
  // A slug that isn't a guide (a bot, a stale link): 404, not a 500 and an error mail.
  if (!c) notFound();
  return renderCard({ kicker: "Graduation", title: c.name, byline: "Graduation photos · Julian Gigola", frames: await framesOf(c.photos) });
}
