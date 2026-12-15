import { CARD_SIZE, CARD_TYPE, framesOf, renderCard } from "@/lib/og/card";
import { BOOK_MENU, pageForSession } from "@/lib/booking/service-pages";
import { FEATURED } from "@/lib/work/work";
import { SESSIONS, isSession } from "@/lib/booking/catalog";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;

const nameOf = (slug: string) => BOOK_MENU.find((x) => x.slug === slug)?.name ?? (isSession(slug) ? SESSIONS[slug].name : slug);

export async function generateImageMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const alt = `Book ${nameOf((await params).slug).toLowerCase()} with Julian Gigola, with sample frames`;
  return [{ id: "card", alt, size: CARD_SIZE, contentType: CARD_TYPE }];
}

export function generateStaticParams() {
  return Object.keys(SESSIONS).map((slug) => ({ slug }));
}

/* Which of a session's picks (0-based) its card uses, cover first, where the first two will not do. */
const CARD_PICKS: Record<string, number[]> = { portraits: [1, 5] };

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const m = BOOK_MENU.find((x) => x.slug === slug);
  const page = pageForSession(slug);
  /* Julian's picks for the session when it has them, else its covers. */
  const chosen = CARD_PICKS[slug]?.map((i) => page?.picks?.[i]).filter((x): x is string => !!x);
  const frames = chosen?.length
    ? await framesOf(chosen)
    : page?.picks?.length
      ? await framesOf(page.picks)
      : (page?.tiles ?? []).map((t) => t.frame);
  return renderCard({
    kicker: "Book a session",
    title: m?.name ?? (isSession(slug) ? SESSIONS[slug].name : slug[0].toUpperCase() + slug.slice(1)),
    byline: "Book a session · Julian Gigola",
    frames: frames.length ? frames : FEATURED.map((p) => p.images[0]),
  });
}
