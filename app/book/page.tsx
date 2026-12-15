import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { SessionBook } from "@/components/booking/book";
import { Packages } from "@/components/booking/packages";
import { MiniBook } from "@/components/booking/minis";
import { LdJson } from "@/components/site/ld-json";
import { breadcrumbGraph } from "@/lib/og/seo";
import { isSession } from "@/lib/booking/catalog";

export const metadata: Metadata = {
  title: "Book a session",
  description:
    "Pick a session and a time: portraits, graduation, headshots, studio digitals, model tests, and weddings in the San Francisco Bay Area.",
  alternates: { canonical: "/book" },
  ...shareOg(
    "Book a session",
    "Portraits, graduation, headshots, studio digitals, model tests, and weddings in the San Francisco Bay Area. Pick a time on my calendar.",
  ),
};

/* The package cards; `?session=` (the old links) opens that session's stepper, `?mini=` a mini session's (review A4). */
export default async function BookPage({ searchParams }: { searchParams: Promise<{ session?: string; mini?: string }> }) {
  const { session, mini } = await searchParams;
  if (typeof mini === "string" && mini) return <MiniBook slug={mini} />;
  return (
    <>
      <LdJson data={breadcrumbGraph([{ name: "Book", href: "/book" }])} />
      {isSession(session) ? <SessionBook slug={session} /> : <Packages />}
    </>
  );
}
