import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";
import { brandBlocks } from "@/lib/work/brand-blocks";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Brand campaigns photographed and directed by Julian Gigola";

/* The blocks' lead frames, in the page's order. */
export default function Image() {
  return renderCard({
    kicker: "Brand Campaigns",
    title: "Brand Campaigns",
    byline: "Photography and direction · California based, travel worldwide",
    frames: brandBlocks().map((b) => b.shots[0]),
  });
}
