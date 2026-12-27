import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { LdJson } from "@/components/site/ld-json";
import { portfolioGraph } from "@/lib/og/seo";
import { WorkIndex } from "@/components/portfolio/work";
import type { WorkPayload } from "@/components/portfolio/work-tiles";
import type { FrameItem } from "@/components/portfolio/frame-view";
import { CATEGORIES, PROJECTS, categoryLabel } from "@/lib/work/work";
import { withSpec } from "@/lib/work/brand-blocks";
import ORDER from "@/lib/work/portfolio-order.json";

export const metadata: Metadata = {
  title: "Photography Portfolio, San Francisco Bay Area",
  description:
    "Fashion editorials, brand campaigns, portraits, musician press photos, cover art, and music videos by Julian Gigola, photographer in the San Francisco Bay Area.",
  alternates: { canonical: "/portfolio" },
  ...shareOg("Portfolio", "Fashion editorials, brand campaigns, portraits, press photos, and cover art by Julian Gigola."),
};

/* Julian's order from the Work Order arrange page, then any project it
   doesn't know yet in the site's running order. */
const rank = (slug: string) => {
  const i = ORDER.indexOf(slug);
  return i < 0 ? ORDER.length : i;
};
/* Only a spec project carries a label of its own; the rest read their disciplines. */
const said = (slug: string, label: string) => {
  const l = withSpec(slug, label);
  return l === label ? {} : { l };
};
const WORK: WorkPayload[] = PROJECTS.map((p, i) => [p, i] as const)
  .sort((a, b) => rank(a[0].slug) - rank(b[0].slug) || a[1] - b[1])
  .map(([p]) => ({
    s: p.slug,
    n: p.name,
    d: p.categories.map(categoryLabel),
    ...said(p.slug, p.categories.map(categoryLabel).join(", ")),
    c: p.credits.map((c) => (c.handle ? `@${c.handle}` : c.name)).join(" "),
    f: p.images.length,
    cover: p.cover.src,
  }));

/* `?d=<slug>` opens with that discipline's chip on (`categoryHref`). */
const CHIP = Object.fromEntries(CATEGORIES.map((c) => [c.slug, categoryLabel(c)]));

/* A sleeve's back (`name-b`) follows its front (`name-a`) in the gallery: one
   cell with a Front / Back switch, not two squares. */
function sleeves(out: FrameItem[], f: FrameItem) {
  const prev = out[out.length - 1];
  if (prev && !prev.back && /-b\.\w+$/.test(f.src) && prev.src === f.src.replace(/-b(\.\w+)$/, "-a$1"))
    prev.back = { src: f.src, alt: f.alt.trim() };
  else out.push(f);
  return out;
}

/* These chips show their gallery's frames in the grid
   instead of its one cover. */
const FRAME_CHIPS = ["automotive", "product-stills", "graduation", "events", "headshots", "places", "weddings", "coverart"];
const FRAMES = Object.fromEntries(
  CATEGORIES.filter((c) => FRAME_CHIPS.includes(c.slug)).map((c) => [
    categoryLabel(c),
    PROJECTS.filter((p) => p.categories.some((k) => k.slug === c.slug))
      .flatMap((p) =>
        p.images.map((f) => ({
          s: p.slug,
          src: f.src,
          alt: f.alt ?? p.name,
          wide: f.width > f.height * 1.05,
          sq: Math.abs(f.width / f.height - 1) < 0.02,
        })),
      )
      .reduce(sleeves, [] as FrameItem[]),
  ]),
);

/* The old strip of disciplines is retired. */
export default function WorkPage() {
  return (
    <>
      <LdJson data={portfolioGraph()} />
      <WorkIndex work={WORK} chip={CHIP} frames={FRAMES} />
    </>
  );
}
