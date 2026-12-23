import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectView } from "@/components/portfolio/project";
import { SPREADS } from "@/lib/work/added";
import { OPENERS } from "@/lib/work/openers";
import { getProject, nextAfter } from "@/lib/work/work";

/* The new opening while it is off for visitors (lib/flags/pjopen.ts): the eight with an opener, and one that opens on
   a vertical. No link leads here and search is told to stay out. Goes when the flag does. */
export const dynamicParams = false;
export const generateStaticParams = () => [...Object.keys(OPENERS), "aesc"].map((slug) => ({ slug }));
export const metadata: Metadata = { title: "Preview", robots: { index: false, follow: false } };

export default async function PreviewPage(props: PageProps<"/portfolio/[slug]/preview">) {
  const { slug } = await props.params;
  const project = getProject(slug);
  if (!project) notFound();
  const next = nextAfter(project);
  return (
    <ProjectView
      open
      project={project}
      spread={SPREADS[slug]}
      next={
        next && {
          href: `/portfolio/${next.slug}`,
          name: `Next: ${next.name}`,
          cover: next.images.find((f) => f.width <= f.height) ?? next.images[0],
        }
      }
    />
  );
}
