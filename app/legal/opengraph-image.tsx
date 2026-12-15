import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Terms and privacy for Julian Gigola’s site, juliangigola.com";

export default function Image() {
  return renderCard({
    kicker: "Legal",
    title: "Terms and privacy",
    byline: "The site, the photographs, and your data",
    frames: [],
  });
}
