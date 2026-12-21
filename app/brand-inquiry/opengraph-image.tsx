import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";
import { FEATURED } from "@/lib/work/work";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Brand campaign inquiry with Julian Gigola: brief a brand or campaign shoot";

/* The page's own card, drawn like the contact pages': its shareOg block replaces the layout's, image included. */
export default function Image() {
  const pool = FEATURED.map((p) => p.images[0]);
  return renderCard({
    kicker: "Contact",
    title: "Brand inquiry",
    byline: "Brand and campaign work",
    frames: [...pool.slice(4), ...pool.slice(0, 4)],
  });
}
