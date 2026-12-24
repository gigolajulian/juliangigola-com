import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { notFound } from "next/navigation";
import { LdJson } from "@/components/site/ld-json";
import { BOOKING_PAGES, bookingHref, bookingPage } from "@/lib/booking/service-pages";
import { LINKABLE, getProject } from "@/lib/work/work";
import { serviceGraph } from "@/lib/og/seo";
import { ServiceBook } from "@/components/booking/service";

/* ── a booking page ───────────────────────────────────────────────
 * One service, at the root: /headshots, /graduation-photos. Built from
 * the homepage's own screens: its floating cover with this service's
 * photographs and title, the testimonials, the details and questions on
 * one screen, and the form, set to this service. The words are in
 * `lib/booking/service-pages.ts`.
 * ─────────────────────────────────────────────────────────────── */

/* Prerendered, and rendered on request where the prerendered copy is
   not there: a Workers preview upload carries no cache, and
   `dynamicParams = false` turned every miss into a 404. Any address
   at the root that `lib/booking/service-pages.ts` does not list is a 404 all the
   same, from `notFound()` below. */
export function generateStaticParams() {
  return BOOKING_PAGES.map((p) => ({ service: p.slug }));
}

export async function generateMetadata(props: PageProps<"/[service]">): Promise<Metadata> {
  const { service } = await props.params;
  const page = bookingPage(service);
  // A miss renders not-found.tsx; with {} here the client swapped its title for the homepage's after hydration (audit 2026-12-02).
  if (!page) return { title: "Frame not found", robots: { index: false, follow: true } };
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: bookingHref(page) },
    ...shareOg(page.name, `${page.name} with Julian Gigola in the San Francisco Bay Area. ${page.rate}.`),
  };
}

export default async function BookingPage(props: PageProps<"/[service]">) {
  const { service } = await props.params;
  const page = bookingPage(service);
  if (!page) notFound();

  /* The cover's frames: each tile's photograph, opening what the
     tile opens (the gallery, or a project). Headshot 09 stays in the
     gallery, not on the cover. */
  const work = page.tiles
    .filter((t) => !t.frame.src.endsWith("/headshots/09.jpg"))
    .flatMap((t) => {
      const project = getProject(t.href.split("/").pop() ?? "");
      return project ? [{ ...project, cover: t.frame }] : [];
    });
  /* A session carries its gallery as a screen of its own: the frames chosen for it (`picks`,
     `lib/booking/service-pages.ts`; a pick may come from any set), otherwise its own tiles. */
  const sheet = !page.session
    ? undefined
    : page.picks
      ? page.picks.flatMap((src) => LINKABLE.flatMap((p) => p.images).filter((f) => f.src === src).slice(0, 1))
      : page.tiles.map((t) => t.frame);
  const graph = (
    <LdJson
      data={serviceGraph({
        url: bookingHref(page),
        name: page.name,
        service: page.service,
        description: page.description,
        price: page.price,
        faqs: page.faqs,
        places: page.where.map((w) => w.name),
      })}
    />
  );

  return (
    <>
      {graph}
      <ServiceBook page={page} frames={sheet ?? work.map((p) => p.cover)} />
    </>
  );
}
