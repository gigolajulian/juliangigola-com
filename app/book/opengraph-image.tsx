import { CARD_SIZE, CARD_TYPE, framesOf, renderCard } from "@/lib/og/card";
import { pageForSession } from "@/lib/booking/service-pages";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Book a photo session with Julian Gigola, with sample frames from each session";

/* The Portraits session: its first pick in the middle, the next two beside it. */
export default async function Image() {
  const page = pageForSession("portraits")!;
  const frames = page.picks?.length ? await framesOf(page.picks) : page.tiles.map((t) => t.frame);
  return renderCard({
    kicker: "Sessions",
    title: "Book a session",
    byline: "Portraits, graduation, headshots",
    frames,
  });
}
