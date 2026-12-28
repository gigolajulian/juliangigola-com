import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { ClientGrid } from "@/components/about/client-marks";
import { BrandInquiry } from "@/components/contact/brand-inquiry";

const DESCRIPTION = "Brief me on a brand or campaign shoot: what it is, when it runs, and the budget. I’ll reply with an approach and a quote.";

export const metadata: Metadata = {
  title: "Brand campaign inquiry",
  description: DESCRIPTION,
  alternates: { canonical: "/brand-inquiry" },
  ...shareOg("Brand campaign inquiry", DESCRIPTION),
};

export default function BrandInquiryPage() {
  return (
    <BrandInquiry>
      <ClientGrid row />
    </BrandInquiry>
  );
}
