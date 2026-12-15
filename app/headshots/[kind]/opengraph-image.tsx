import { CARD_SIZE, CARD_TYPE } from "@/lib/og/card";
import { guideCard } from "@/lib/og/guide-card";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;

export async function generateImageMetadata({ params }: { params: Promise<{ kind: string }> }) {
  const alt = `${(await params).kind} headshots by Julian Gigola, sample frames`.replace(/^./, (c) => c.toUpperCase());
  return [{ id: "card", alt, size: CARD_SIZE, contentType: CARD_TYPE }];
}

export function generateStaticParams() {
  return ["teams", "models", "linkedin", "actors"].map((kind) => ({ kind }));
}

export default async function Image({ params }: { params: Promise<{ kind: string }> }) {
  return guideCard(`headshots/${(await params).kind}`, "Headshots · Julian Gigola");
}
