import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { aboutGraph } from "@/lib/og/seo";
import { LdJson } from "@/components/site/ld-json";
import { About } from "@/components/about/about";

export const metadata: Metadata = {
  // The name leads here, so the layout's " | Julian Gigola" would say it twice.
  title: { absolute: "About Julian Gigola | Photographer, SF Bay Area" },
  description:
    "Creative director for fashion editorials, music, and brands. Headshots, portraits, graduations, and weddings in San Francisco, San Jose, and the Bay Area.",
  alternates: { canonical: "/about" },
  ...shareOg(
    "About",
    "I’m Julian Gigola, a photographer and creative director with a studio in San Jose. I shoot fashion editorials, music campaigns, and brand work for clients including Wired.",
  ),
};

export default function AboutPage() {
  return (
    <>
      <LdJson data={aboutGraph()} />
      <About />
    </>
  );
}
