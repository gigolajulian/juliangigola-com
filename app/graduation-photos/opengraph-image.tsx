import { CARD_SIZE, CARD_TYPE } from "@/lib/og/card";
import Image from "../[service]/opengraph-image";

// The [service] card can't answer here: a dynamic child folder claims /graduation-photos/opengraph-image first.
export const size = CARD_SIZE;
export const contentType = CARD_TYPE;
export const alt = "Graduation photos in San Jose and San Francisco by Julian Gigola";

export default function Card() {
  return Image({ params: Promise.resolve({ service: "graduation-photos" }) });
}
