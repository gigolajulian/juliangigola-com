import type { Metadata } from "next";
import { PicksSheet } from "@/components/proofs/picks-sheet";

// The picks contact sheet (components/proofs/picks-sheet.tsx), opened from a gallery on the proofs desk. Out of the index like /admin.
export const metadata: Metadata = {
  title: "PICKS",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default async function PicksPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return (
    // `data-lead-app`: no site header. `data-picks`: a light page, no footer (app/styles/admin.css).
    <div data-lead-app data-picks>
      <PicksSheet token={typeof token === "string" ? token : ""} />
    </div>
  );
}
