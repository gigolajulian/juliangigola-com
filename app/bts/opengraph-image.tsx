import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";
import { WITH_BTS } from "@/lib/work/work";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Behind the scenes on Julian Gigola's shoots, stills from set";

/* The first still of each shoot's behind the scenes (clips left out). */
export default function Image() {
  const stills = WITH_BTS.map((p) => p.bts!.frames.find((f) => !f.src.endsWith(".mp4"))).filter((f) => !!f);
  return renderCard({ kicker: "BTS", title: "Behind the scenes", byline: "On set · Julian Gigola", frames: stills });
}
