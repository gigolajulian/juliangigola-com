import { CARD_SIZE, CARD_TYPE } from "@/lib/og/card";
import { guideCard } from "@/lib/og/guide-card";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Album and single cover art photographed by Julian Gigola";

export default function Image() {
  return guideCard("music-photography/cover-art", "Music · Julian Gigola");
}
