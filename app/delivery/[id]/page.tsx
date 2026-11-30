import type { Metadata } from "next";
import { headers } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deliveryIn } from "@/lib/proofs/delivery-serve";
import { PassGate, Shut } from "@/components/proofs/pass-gate";
import { DELIVERY_CARD, deliveryView, previewFinal } from "@/lib/proofs/proof-model";
import { DeliveryGallery } from "@/components/proofs/delivery";

/* ── /delivery/<id>: a client's finished photos ──────────────────
 * Unlisted like /proof: noindex, no sitemap. The link preview is the
 * site's own card, unless a final has five stars in Lightroom: then a
 * crop of the first one (Julian 2026-11-29). A gallery behind a password
 * or offline keeps the site's card.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const base: Metadata = {
  title: "Your photos",
  description: "Photos from Julian Gigola.",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false, noimageindex: true } },
  referrer: "no-referrer",
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { env } = await getCloudflareContext({ async: true });
  const g = await deliveryIn(env, id, null);
  const f = "shut" in g ? null : previewFinal(g.p);
  if (!f) return base;
  // The URL carries the frame, so a new five-star pick is a new URL and no app shows a stale preview.
  const images = [{ url: `/delivery/${id}/card?f=${encodeURIComponent(f.id)}`, ...DELIVERY_CARD, alt: "Photos by Julian Gigola" }];
  return {
    ...base,
    openGraph: { title: "Your photos | Julian Gigola", description: "Photos from Julian Gigola.", url: `/delivery/${id}`, images },
    twitter: { card: "summary_large_image", images },
  };
}

export default async function DeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { env } = await getCloudflareContext({ async: true });
  const g = await deliveryIn(env, id, (await headers()).get("cookie"));
  if ("shut" in g) return g.shut === "locked" ? <PassGate id={id} kind="photos" /> : <Shut offline={g.shut === "offline"} />;
  return <DeliveryGallery id={id} initial={deliveryView(g.p)} />;
}
