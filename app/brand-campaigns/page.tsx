import type { Metadata } from "next";
import { BrandBlocks } from "@/components/portfolio/brand-blocks";
import { BRANDS, brandBlocks, brandCounts } from "@/lib/work/brand-blocks";
import { DISCIPLINE_SEO, brandCampaignsGraph } from "@/lib/og/seo";
import { LdJson } from "@/components/site/ld-json";
import { shareMeta } from "@/lib/og/share";
import { nextDiscipline } from "@/lib/work/work";

/* Brand campaigns is a page of its own, a block per brand (components/portfolio/brand-blocks.tsx).
   The old `/portfolio/campaigns` and `/portfolio?d=campaigns` redirect here (next.config.ts). The share card: ./opengraph-image.tsx. */

export function generateMetadata(): Metadata {
  const seo = DISCIPLINE_SEO.campaigns;
  const description = seo.description(brandCounts(BRANDS).campaigns);
  const card = shareMeta("Brand Campaigns", description);
  // shareMeta's bare name is for the card; <title> is worded for the search.
  return { title: seo.title, description, alternates: { canonical: "/brand-campaigns" }, openGraph: card.openGraph, twitter: card.twitter };
}

export default function BrandCampaignsPage() {
  const onwards = nextDiscipline("campaigns");
  const graph = brandCampaignsGraph(brandBlocks().map((b) => ({ slug: b.slug, name: b.label, image: b.shots[0].src })));
  return (
    <>
      <LdJson data={graph} />
      <BrandBlocks next={onwards} />
    </>
  );
}
