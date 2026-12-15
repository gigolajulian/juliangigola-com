import { CARD_SIZE, CARD_TYPE } from "@/lib/og/card";
import { guideCard } from "@/lib/og/guide-card";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Julian Gigola";

export function generateStaticParams() {
  return ["teams", "models", "linkedin", "actors"].map((kind) => ({ kind }));
}

export default async function Image({ params }: { params: Promise<{ kind: string }> }) {
  return guideCard(`headshots/${(await params).kind}`, "Headshots · Julian Gigola");
}
