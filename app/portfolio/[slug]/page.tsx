import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CoverPage } from "@/components/cover/cover-page";
import { CANONICAL_TO } from "@/lib/work/project-href";
import { DISCIPLINE_SEO, GALLERY_SEO, SESSION_SEO, projectDescription, projectGraph, projectTitle } from "@/lib/og/seo";
import { projectFacts, shareMeta } from "@/lib/og/share";
import { LdJson } from "@/components/site/ld-json";
import { ProjectView } from "@/components/portfolio/project";
import { ProductStills } from "@/components/portfolio/product-stills";
import { BrandBlocks } from "@/components/portfolio/brand-blocks";
import { BRANDS } from "@/lib/work/brand-blocks";
import { BookCta } from "@/components/portfolio/book-cta";
import { ctaLine } from "@/lib/booking/cta-line";
import { SPREADS } from "@/lib/work/added";
import {
  LINKABLE,
  UNLISTED,
  COVER_ART,
  COVER_RELEASES,
  getProject,
  isDisciplineGallery,
  nextAfter,
  nextDiscipline,
  titleCase,
} from "@/lib/work/work";

/* ── the case study ───────────────────────────────────────────────
 * The old site rendered a project as a grid of thumbnails with the credits
 * as four lines of plain text above it. For the one page an art director
 * actually evaluates, that buries everything that matters.
 *
 * So: the title and the client first, the sequence full width, and the
 * credits given a proper frame at the end — where someone who has just
 * looked at the work wants to know who else was on it.
 * ─────────────────────────────────────────────────────────────── */

export function generateStaticParams() {
  // `LINKABLE`, not `PROJECTS`: an unlisted project is off every index and
  // still has a page, which is the whole of what unlisted means.
  // Brand campaigns is a page, not a project (components/portfolio/brand-blocks.tsx).
  return [...LINKABLE.map((p) => ({ slug: p.slug })), { slug: "campaigns" }];
}

export async function generateMetadata(props: PageProps<"/portfolio/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  if (slug === "campaigns") {
    const seo = DISCIPLINE_SEO.campaigns;
    const description = seo.description(BRANDS.length);
    const card = shareMeta("Brand Campaigns", description);
    return { title: seo.title, description, alternates: { canonical: "/portfolio/campaigns" }, openGraph: card.openGraph, twitter: card.twitter };
  }
  const project = getProject(slug);
  if (!project) return { title: "Frame not found", robots: { index: false, follow: true } }; // see app/[service]/page.tsx

  /* A bookable session's gallery (Headshots, Graduation, Weddings) keeps the
     title `lib/og/seo.ts` gives it for the search; its share card is unified. */
  const session = SESSION_SEO[project.slug];
  const facts = projectFacts(project);
  const own = GALLERY_SEO[project.slug];
  const card = own ? shareMeta(own.title, own.description) : shareMeta(project.name, facts.description);
  // A discipline that is one gallery (Cover Art, Events, Automotive) is titled as the discipline.
  const gallery = isDisciplineGallery(project) ? DISCIPLINE_SEO[project.slug] : undefined;
  const count = project === COVER_ART ? COVER_RELEASES.length : project.images.length;
  const title = own?.title ?? session?.title ?? gallery?.title ?? projectTitle(project.name, facts.discipline);
  const description = own?.description ?? session?.description ?? gallery?.description(count) ?? projectDescription(project.name, facts.description);

  return {
    title,
    description,
    // weddings, cover art and events are the same subject as a service page, which is the page to rank (audit R1, F10)
    alternates: { canonical: CANONICAL_TO[project.slug] ?? `/portfolio/${project.slug}` },
    /* Unlisted means unlisted. The sitemap already leaves it out, but a
       page off every index that Google still holds is a page Julian took
       off the site and can be found on it anyway - by the one listing he
       does not control. `follow`, because the links out of it are to work
       that is published. */
    ...(UNLISTED.has(project.slug) ? { robots: { index: false, follow: true } } : {}),
    openGraph: card.openGraph,
    twitter: card.twitter,
  };
}

export default async function ProjectPage(props: PageProps<"/portfolio/[slug]">) {
  const { slug } = await props.params;
  if (slug === "campaigns") {
    const onwards = nextDiscipline("campaigns");
    return (
      <>
        <LdJson
          data={projectGraph({
            slug,
            name: "Brand Campaigns",
            kind: "Brand Campaign",
            image: BRANDS[0].frames[0],
            description: DISCIPLINE_SEO.campaigns.description(BRANDS.length),
          })}
        />
        <BrandBlocks next={onwards} />
        <BookCta line={ctaLine()} />
      </>
    );
  }
  const project = getProject(slug);
  if (!project) notFound();

  /* Four of these pages are not projects at all: Event coverage, Cover art,
     Automotive and Places are each one gallery published under a
     discipline's own slug, because there are no separate commissions behind
     them to list. Dressed as an ordinary project, Event coverage read:

       EVENT COVERAGE
       Category      Event coverage
       Frames        22
       Next: ÆRA:WRAITH

     A category row repeating the title, and a "next project" that leaves the
     subject for an unrelated mixed-media shoot. Both are fixed below. */
  const isDiscipline = isDisciplineGallery(project);

  /* Where the foot of the page goes. A discipline has no sibling project, so
     it follows the chips on /work to the next discipline instead of being
     handed whatever sits next in the running order. */
  const onwards = isDiscipline
    ? nextDiscipline(project.categories[0]?.slug ?? "")
    : (() => {
        const next = nextAfter(project);
        return next
          ? {
              href: `/portfolio/${next.slug}`,
              name: `Next: ${next.name}`,
              cover: next.images.find((f) => f.width <= f.height) ?? next.images[0],
              /* ds: the Next band's top line. */
              meta: [next.categories[0] && titleCase(next.categories[0].name), `${String(next.images.length).padStart(2, "0")} frames`]
                .filter(Boolean)
                .join(" · "),
            }
          : undefined;
      })();

  /* Cover art keeps the rack it was given: twenty-four sleeves at 1:1, two
     of them two-sided, which is a catalogue and not a sequence. Everything
     else is a sequence and gets the strip. */
  const crumbs = (
    <LdJson
      data={projectGraph({
        slug: project.slug,
        name: project.name,
        kind: projectFacts(project).discipline,
        image: project.cover?.src ?? project.images[0].src,
        description: projectFacts(project).description,
      })}
    />
  );
  if (project.slug === COVER_ART?.slug) {
    return (
      <>
        {crumbs}
        <CoverPage releases={COVER_RELEASES} onwards={onwards ? { href: onwards.href, name: onwards.name } : undefined} />
        <BookCta line={ctaLine()} />
      </>
    );
  }

  if (project.slug === "product-stills") {
    return (
      <>
        {crumbs}
        <ProductStills project={project} next={onwards ? { href: onwards.href, name: onwards.name } : undefined} />
        <BookCta line={ctaLine()} />
      </>
    );
  }

  /* A vertical page, the client's logo in the head. */
  return (
    <>
      {crumbs}
      <ProjectView project={project} next={onwards} spread={SPREADS[project.slug]} />
      <BookCta line={ctaLine()} />
    </>
  );
}
