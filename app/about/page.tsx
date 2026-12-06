import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { About } from "@/components/about/about";

export const metadata: Metadata = {
  // The name leads here, so the layout's " | Julian Gigola" would say it twice.
  title: { absolute: "About Julian Gigola | Photographer, SF Bay Area" },
  description:
    "Julian Gigola photographs people, mostly for fashion, music, and brands, and covers headshots, portraits, graduations, and weddings across San Francisco, San Jose, and the Bay Area.",
  alternates: { canonical: "/about" },
  ...shareOg(
    "About",
    "I photograph people, mostly for fashion, music, and brands, and cover headshots, portraits, graduations, and weddings across the Bay Area.",
  ),
};

export default function AboutPage() {
  return <About />;
}
