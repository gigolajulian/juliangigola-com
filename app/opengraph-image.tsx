import { CARD_SIZE, CARD_TYPE, renderCard } from "@/lib/og/card";
import { PROJECTS } from "@/lib/work/work";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Julian Gigola, photographer and creative director in the San Francisco Bay Area";

/* Julian's picks (mock, 2026-12-01), fixed so the featured order no longer
   decides them: I WANNA BE A HUMAN 01 in the middle, Azure Bloom and NYX beside it. */
const SRCS = ["/work/i-wanna-be-a-human/01.jpg", "/work/azure-bloom/08.jpg", "/work/nyx/06.jpg"];

export default function Image() {
  const all = PROJECTS.flatMap((p) => p.images);
  const frames = SRCS.map((src) => {
    const f = all.find((x) => x.src === src);
    if (!f) throw new Error(`Share card frame not in the archive: ${src}`);
    return f;
  });
  return renderCard({
    kicker: "San Francisco Bay Area",
    title: "Julian Gigola",
    byline: "Photographer and creative director",
    exact: true,
    frames,
  });
}
