import { notFound } from "next/navigation";
import { CARD_SIZE, CARD_TYPE, framesOf, renderCard } from "@/lib/og/card";
import { BOOKING_PAGES, bookingPage } from "@/lib/booking/service-pages";
import { FEATURED } from "@/lib/work/work";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;

export async function generateImageMetadata({ params }: { params: Promise<{ service: string }> }) {
  const page = bookingPage((await params).service);
  const alt = page ? `${page.title}: sample frames by Julian Gigola` : "Julian Gigola";
  return [{ id: "card", alt, size: CARD_SIZE, contentType: CARD_TYPE }];
}

export function generateStaticParams() {
  return BOOKING_PAGES.map((p) => ({ service: p.slug }));
}

export default async function Image({ params }: { params: Promise<{ service: string }> }) {
  const page = bookingPage((await params).service);
  if (!page) notFound();
  const frames = page.picks?.length ? await framesOf(page.picks) : page.tiles.map((t) => t.frame);
  return renderCard({
    kicker: "Book a session",
    title: page.name,
    byline: "Book a session · Julian Gigola", // no price: a cached preview outlives a price change
    frames: frames.length ? frames : FEATURED.map((p) => p.images[0]),
  });
}
