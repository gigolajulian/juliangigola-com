import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";
import { FEATURED } from "@/lib/work/work";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Inquire about a shoot or a commission with Julian Gigola";

export default function Image() {
  const pool = FEATURED.map((p) => p.images[0]);
  return renderCard({
    kicker: "Contact",
    title: "Inquire",
    byline: "Campaigns, editorial, cover art",
    frames: [...pool.slice(4), ...pool.slice(0, 4)],
  });
}
