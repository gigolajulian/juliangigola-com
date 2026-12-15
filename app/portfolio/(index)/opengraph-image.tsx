import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";
import { FEATURED } from "@/lib/work/work";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Selected work by Julian Gigola: fashion, brand, portrait, and music photography";

export default function Image() {
  const pool = FEATURED.map((p) => p.images[0]);
  return renderCard({
    kicker: "Portfolio",
    title: "Portfolio",
    byline: "Selected work · Julian Gigola",
    frames: [pool[3]],
    spare: pool,
  });
}
