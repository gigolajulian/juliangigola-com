import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { About } from "@/components/about/about";

export const metadata: Metadata = {
  // The name leads here, so the layout's " | Julian Gigola" would say it twice.
  title: { absolute: "About Julian Gigola | Photographer, SF Bay Area" },
  description:
    "Creative director for fashion editorials, music, and brands. Headshots, portraits, graduations, and weddings in San Francisco, San Jose, and the Bay Area.",
  alternates: { canonical: "/about" },
  ...shareOg(
    "About",
    "I’m a photographer and creative director based in the Bay Area, shooting fashion editorials, music campaigns, and brand work for clients including Wired.",
  ),
};

export default function AboutPage() {
  return <About />;
}
