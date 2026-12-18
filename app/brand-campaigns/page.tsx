import type { Metadata } from "next";
import { BrandBlocks } from "@/components/portfolio/brand-blocks";
import { BookCta } from "@/components/portfolio/book-cta";
import { ctaLine } from "@/lib/booking/cta-line";
import { BRANDS } from "@/lib/work/brand-blocks";
import { DISCIPLINE_SEO } from "@/lib/og/seo";
import { shareMeta } from "@/lib/og/share";
import { nextDiscipline } from "@/lib/work/work";

/* Brand campaigns is a page of its own, a block per brand (components/portfolio/brand-blocks.tsx).
   The old `/portfolio/campaigns` and `/portfolio?d=campaigns` redirect here (next.config.ts). */

export function generateMetadata(): Metadata {
  const seo = DISCIPLINE_SEO.campaigns;
  const description = seo.description(BRANDS.length);
  const card = shareMeta("Brand Campaigns", description);
  return { title: seo.title, description, alternates: { canonical: "/brand-campaigns" }, openGraph: card.openGraph, twitter: card.twitter };
}

export default function BrandCampaignsPage() {
  const onwards = nextDiscipline("campaigns");
  return (
    <>
      <BrandBlocks next={onwards} />
      <BookCta line={ctaLine()} />
    </>
  );
}
