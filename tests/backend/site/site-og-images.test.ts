import { describe, expect, it } from "vitest";
import * as home from "@/app/opengraph-image";
import * as about from "@/app/about/opengraph-image";
import * as book from "@/app/book/opengraph-image";
import * as bookSlug from "@/app/book/[slug]/opengraph-image";
import * as contact from "@/app/contact/opengraph-image";
import * as contactForm from "@/app/contact/form/opengraph-image";
import * as legal from "@/app/legal/opengraph-image";
import * as portfolio from "@/app/portfolio/(index)/opengraph-image";
import * as video from "@/app/portfolio/(index)/video/opengraph-image";
import * as project from "@/app/portfolio/[slug]/opengraph-image";
import * as service from "@/app/[service]/opengraph-image";
import * as bts from "@/app/bts/opengraph-image";
import * as campus from "@/app/graduation-photos/[campus]/opengraph-image";
import * as headshots from "@/app/headshots/[kind]/opengraph-image";
import * as coverArt from "@/app/music-photography/cover-art/opengraph-image";
import * as sanFrancisco from "@/app/san-francisco-photographer/opengraph-image";
import * as sanJose from "@/app/san-jose-photographer/opengraph-image";
import { LINKABLE } from "@/lib/work/work";
import { BOOKING_PAGES } from "@/lib/booking/service-pages";
import { SESSIONS } from "@/lib/booking/catalog";
import { CAMPUS_GUIDES } from "@/lib/graduation/campus-guides";

/* Every share card is the same 1200x630 JPEG with the site's name as its
   alt; the dynamic ones are drawn for each address the page prerenders. */
const CARDS = {
  home,
  about,
  book,
  bookSlug,
  contact,
  contactForm,
  legal,
  portfolio,
  video,
  project,
  service,
  bts,
  campus,
  headshots,
  coverArt,
  sanFrancisco,
  sanJose,
};

describe("opengraph images", () => {
  it.each(Object.entries(CARDS))("%s is a 1200x630 JPEG with its own alt", async (_, card) => {
    expect(typeof card.default).toBe("function");
    if ("generateImageMetadata" in card) return; // checked below, per address
    expect(card.size).toEqual({ width: 1200, height: 630 });
    expect(card.contentType).toBe("image/jpeg");
    expect(card.alt).toContain("Julian Gigola");
    expect(card.alt.length).toBeGreaterThan(20);
  });

  it("gives each dynamic card an alt that names the page", async () => {
    const [p] = await project.generateImageMetadata({ params: Promise.resolve({ slug: "nyx" }) });
    expect(p).toMatchObject({ size: { width: 1200, height: 630 }, contentType: "image/jpeg", alt: "NYX, Fashion Editorial, photographed by Julian Gigola" });
    const [s] = await service.generateImageMetadata({ params: Promise.resolve({ service: "headshots" }) });
    expect(s.alt).toContain("Headshot Photographer");
    const [b] = await bookSlug.generateImageMetadata({ params: Promise.resolve({ slug: "portraits" }) });
    expect(b.alt).toBe("Book portraits with Julian Gigola, with sample frames");
    const [h] = await headshots.generateImageMetadata({ params: Promise.resolve({ kind: "teams" }) });
    expect(h.alt).toBe("Teams headshots by Julian Gigola, sample frames");
    const [c] = await campus.generateImageMetadata({ params: Promise.resolve({ campus: CAMPUS_GUIDES[0].slug }) });
    expect(c.alt).toContain(CAMPUS_GUIDES[0].name);
  });

  it("draws a card for every page the dynamic routes prerender", () => {
    expect(project.generateStaticParams()).toEqual(LINKABLE.map((p) => ({ slug: p.slug })));
    expect(service.generateStaticParams()).toEqual(BOOKING_PAGES.map((p) => ({ service: p.slug })));
    expect(bookSlug.generateStaticParams()).toEqual(Object.keys(SESSIONS).map((slug) => ({ slug })));
    expect(campus.generateStaticParams()).toEqual(CAMPUS_GUIDES.map((c) => ({ campus: c.slug })));
  });

  // A slug that isn't a page (a bot, a stale link) answers 404, not a crash and a site error mail.
  it.each([
    ["campus", () => campus.default({ params: Promise.resolve({ campus: "no-such-campus" }) })],
    ["project", () => project.default({ params: Promise.resolve({ slug: "no-such-project" }) })],
    ["service", () => service.default({ params: Promise.resolve({ service: "no-such-service" }) })],
    ["headshots", () => headshots.default({ params: Promise.resolve({ kind: "no-such-kind" }) })],
  ])("%s card for an unknown slug is a 404", async (_, draw) => {
    await expect(draw()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });
});
