import { describe, expect, it } from "vitest";
import * as project from "@/app/portfolio/[slug]/page";
import * as service from "@/app/[service]/page";
import * as book from "@/app/book/[slug]/page";
import * as campus from "@/app/graduation-photos/[campus]/page";
import { LINKABLE, UNLISTED } from "@/lib/work/work";
import { CANONICAL_TO } from "@/lib/work/project-href";
import { BOOK_MENU, BOOKING_PAGES, pageForSession } from "@/lib/booking/service-pages";
import { BOOK_ROWS } from "@/lib/home/data";
import { ABOUT } from "@/components/home/book-online";
import { SESSIONS } from "@/lib/booking/catalog";
import { CAMPUS_GUIDES } from "@/lib/graduation/campus-guides";
import { DISCIPLINE_SEO, GALLERY_SEO, SESSION_SEO } from "@/lib/og/seo";

/* The dynamic pages' static params and metadata: which addresses are
   prerendered, the canonical each one claims, and an empty answer (the
   page then 404s) for a slug that is not there. */

const params = <T,>(p: T) => ({ params: Promise.resolve(p) }) as never;

describe("/portfolio/[slug]", () => {
  it("prerenders every linkable project, unlisted ones included", () => {
    expect(project.generateStaticParams()).toEqual(LINKABLE.map((p) => ({ slug: p.slug })));
  });

  it("claims its own canonical, noindexes an unlisted one, and titles an unknown slug as the 404", async () => {
    for (const p of LINKABLE) {
      const m = await project.generateMetadata(params({ slug: p.slug }));
      expect(m.alternates?.canonical).toBe(CANONICAL_TO[p.slug] ?? `/portfolio/${p.slug}`);
      const seo = GALLERY_SEO[p.slug] ?? SESSION_SEO[p.slug] ?? DISCIPLINE_SEO[p.slug];
      // a session or one-gallery discipline is titled for its search; a project keeps its name and says what it is
      if (seo) expect(m.title).toBe(seo.title);
      else {
        expect(String(m.title).startsWith(p.name), p.slug).toBe(true);
        expect(String(m.description).length, p.slug).toBeLessThanOrEqual(165);
      }
      if (UNLISTED.has(p.slug)) expect(m.robots).toEqual({ index: false, follow: true });
      else expect(m.robots).toBeUndefined();
    }
    expect(await project.generateMetadata(params({ slug: "wired-magazine" }))).toMatchObject({
      title: "WIRED MAGAZINE, Brand Campaign",
      description: "WIRED MAGAZINE: Brand Campaigns by Julian Gigola, with client Wired. Photographer and creative director in the San Francisco Bay Area.",
    });
    for (const [slug, title] of [["oakley-x-nike", "OAKLEY X NIKE, Spec Campaign"], ["diesel", "DIESEL: FOR SUCCESSFUL LIVING, Spec Campaign"]]) {
      const m = await project.generateMetadata(params({ slug }));
      expect(m.title).toBe(title);
      expect(m.description, slug).toContain("Spec Campaign by Julian Gigola");
      expect(JSON.stringify(m), slug).not.toMatch(/brand campaign/i);
    }
    expect((await project.generateMetadata(params({ slug: "coverart" }))).title).toBe("Album & Single Cover Art, SF Bay Area");
    expect(await project.generateMetadata(params({ slug: "no-such-project" }))).toEqual({ title: "Frame not found", robots: { index: false, follow: true } });
  });
});

describe("/[service]", () => {
  it("prerenders each booking page and gives it its own title and canonical", async () => {
    expect(service.generateStaticParams()).toEqual(BOOKING_PAGES.map((p) => ({ service: p.slug })));
    for (const p of BOOKING_PAGES) {
      const m = await service.generateMetadata(params({ service: p.slug }));
      expect(m).toMatchObject({ title: p.title, description: p.description, alternates: { canonical: `/${p.slug}` } });
    }
    expect(await service.generateMetadata(params({ service: "nope" }))).toEqual({ title: "Frame not found", robots: { index: false, follow: true } });
  });
});

describe("/book/[slug]", () => {
  it("prerenders every session, titled in lowercase", async () => {
    expect(book.generateStaticParams()).toEqual(Object.keys(SESSIONS).map((slug) => ({ slug })));
    for (const slug of Object.keys(SESSIONS).filter((s) => s !== "consultation")) {
      const m = await book.generateMetadata(params({ slug }));
      const name = BOOK_MENU.find((x) => x.slug === slug)?.name ?? SESSIONS[slug as keyof typeof SESSIONS].name;
      expect(m.title).toBe(`Book ${name.toLowerCase()}`);
      expect(m.alternates?.canonical).toMatch(/^\/[a-z/-]+$/);
    }
  });

  it("points a session with a landing page at that page, so the two never compete in search", async () => {
    const canon = async (slug: string) => (await book.generateMetadata(params({ slug }))).alternates?.canonical;
    expect(await canon("headshots")).toBe("/headshots");
    expect(await canon("graduation")).toBe("/graduation-photos");
    expect(await canon("studio-digitals")).toBe("/model-digitals");
    expect(await canon("portraits")).toBe("/portraits");
    expect(await canon("model-test")).toBe("/book/model-test");
  });

  it("sends the homepage's 'More about this session' to the same landing pages", () => {
    for (const r of BOOK_ROWS) expect(ABOUT[r.slug] ?? `/book/${r.slug}`).toBe(pageForSession(r.slug) ? `/${pageForSession(r.slug)!.slug}` : `/book/${r.slug}`);
  });

  it("has a consultation page of its own and nothing for an unknown slug", async () => {
    expect(await book.generateMetadata(params({ slug: "consultation" }))).toMatchObject({
      title: "Book a consultation",
      alternates: { canonical: "/book/consultation" },
    });
    expect(await book.generateMetadata(params({ slug: "nope" }))).toEqual({});
  });
});

describe("/graduation-photos/[campus]", () => {
  it("prerenders each guide under the graduation page", async () => {
    expect(campus.generateStaticParams()).toEqual(CAMPUS_GUIDES.map((c) => ({ campus: c.slug })));
    for (const c of CAMPUS_GUIDES) {
      const m = await campus.generateMetadata(params({ campus: c.slug }));
      expect(m).toMatchObject({ title: c.title, alternates: { canonical: `/graduation-photos/${c.slug}` } });
    }
    expect(await campus.generateMetadata(params({ campus: "nope" }))).toEqual({ title: "Frame not found", robots: { index: false, follow: true } });
  });
});
