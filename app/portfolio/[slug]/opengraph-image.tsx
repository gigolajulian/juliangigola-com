import { notFound } from "next/navigation";
import { CARD_SIZE, CARD_TYPE, clientMark, renderCard } from "@/lib/og/card";
import { projectFacts } from "@/lib/og/share";
import { projectTitle } from "@/lib/og/seo";
import { LINKABLE, getProject } from "@/lib/work/work";
import { markFor } from "@/lib/work/press";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

export const size = CARD_SIZE;
export const contentType = CARD_TYPE;

export async function generateImageMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = getProject((await params).slug);
  // Unknown slug: the card itself 404s.
  const alt = p ? `${projectTitle(p.name, projectFacts(p).discipline)}, photographed by Julian Gigola` : "Julian Gigola";
  return [{ id: "card", alt, size: CARD_SIZE, contentType: CARD_TYPE }];
}

/* A project names a frame to sit beside its cover when the next in order is not the one. */
const SECOND: Record<string, string> = { ukiyosunknown: "/work/ukiyosunknown/03.jpg" };

export function generateStaticParams() {
  return LINKABLE.map((p) => ({ slug: p.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const p = getProject((await params).slug);
  if (!p) notFound();
  const { discipline } = projectFacts(p);
  const key = markFor(p.slug)?.slug;
  const file = key && (await readdir(join(process.cwd(), "assets/clients"))).find((f) => f.replace(/\.\w+$/, "") === key);
  const mark = file ? await clientMark(file) : null;
  const second = SECOND[p.slug] && p.images.find((f) => f.src === SECOND[p.slug]);
  const frames = second ? [p.images[0], second, ...p.images.filter((f) => f !== p.images[0] && f !== second)] : p.images;
  return renderCard({ kicker: discipline, title: p.name, byline: `${discipline} · Julian Gigola`, frames, mark });
}
