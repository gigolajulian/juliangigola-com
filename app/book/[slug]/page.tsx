import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { BOOK_MENU, bookingHref, pageForSession } from "@/lib/booking/service-pages";
import { SessionBook } from "@/components/booking/book";
import { SESSIONS, isSession } from "@/lib/booking/catalog";
import { shareOg } from "@/lib/og/share";
import { LdJson } from "@/components/site/ld-json";
import { serviceGraph } from "@/lib/og/seo";

/* One session's booking on a page of its own, for
   book.juliangigola.com/<session>. V3's stepper for every session; a
   commission without one (music, brand) goes to its own page. */

/** A description in the 70 to 160 characters a results page shows: cut at a sentence, or lengthened by a line. */
const fit = (s = "") => {
  if (s.length > 160) return s.slice(0, 160).replace(/(?<=\.) [^.]*$/, "");
  return s.length < 70 ? `${s} Pick a time on my calendar.` : s;
};

const item = (slug: string) => BOOK_MENU.find((m) => m.slug === slug);

export function generateStaticParams() {
  return Object.keys(SESSIONS).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const slug = (await params).slug;
  if (slug === "consultation")
    return {
      title: "Book a consultation",
      description: "15 minutes, phone or video. Pick a time on my calendar to talk through a shoot, a quote, or a release.",
      alternates: { canonical: "/book/consultation" },
      ...shareOg("Book a consultation", "15 minutes, phone or video, with Julian Gigola. Pick a time on my calendar."),
    };
  const m = item(slug);
  const name = item(slug)?.name ?? (isSession(slug) ? SESSIONS[slug].name : undefined);
  // The session in lowercase in the title, as in "Book studio digitals".
  const title = `Book ${(name ?? slug).toLowerCase()}`;
  const card = shareOg(title, `${name ?? "A session"} with Julian Gigola in the San Francisco Bay Area. Pick a time on my calendar.`);
  // A session with a landing page (/headshots) sends search there; the booking step stays out of the race (2026-11-29).
  const home = pageForSession(slug);
  const canonical = home ? bookingHref(home) : `/book/${slug}`;
  if (!m && isSession(slug)) return { title, description: fit(SESSIONS[slug].blurb), alternates: { canonical }, ...card };
  return m ? { title, description: fit(m.blurb), alternates: { canonical }, ...card } : {};
}

export default async function BookSession({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  if (isSession(slug)) {
    const s = SESSIONS[slug];
    return (
      <>
        <LdJson
          data={serviceGraph({
            url: `/book/${slug}`,
            name: s.name,
            service: s.name,
            description: s.blurb ?? `${s.name} with Julian Gigola in the San Francisco Bay Area.`,
            price: s.from,
            faqs: [],
            places: [],
            parent: { href: "/book", name: "Book a session" },
          })}
        />
        <SessionBook slug={slug} />
      </>
    );
  }
  // The pre-V3 card is gone: a commission's old /book address lands on its page.
  const m = item(slug);
  if (!m) notFound();
  permanentRedirect(m.page ?? "/book");
}
