import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Music videos and brand films directed by Julian Gigola";

/* A still from Purgation (`public/films/`), Julian's swap for the drone shot (2026-12-01). */
export default function Image() {
  const still = (src: string, width: number, height: number) => ({ src, width, height, alt: "", color: "#0b0b0a" });
  return renderCard({
    kicker: "Motion",
    title: "Video",
    byline: "Music videos and commercials",
    frames: [still("/films/purgation-full.jpg", 1920, 1080)],
  });
}
