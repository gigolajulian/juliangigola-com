import type { Metadata } from "next";
import "@/app/styles/proof.css"; // the client pages only, never the public site
import "@/app/styles/gallery-nine.css";
import { cache } from "react";
import { headers } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deliveryIn } from "@/lib/proofs/delivery-serve";
import { PassGate, Shut } from "@/components/proofs/pass-gate";
import { deliveryView, THUMB_W } from "@/lib/proofs/proof-model";
import { DeliveryGallery } from "@/components/proofs/delivery";
import { DCARD, deliveryCardOf } from "@/lib/proofs/delivery-card";
import { compOf } from "@/lib/proofs/comp-card-data";
import { findLead } from "@/lib/leads/lead-store";
import { sealerFor } from "@/lib/seal";

/* ── /delivery/<id>: a client's finished photos ──────────────────
 * Unlisted like /proof: noindex, no sitemap. The link preview is the
 * gallery's own cover at 800px (Julian, 2026-11-30: a texted link should
 * show a photo from it), and only while it opens: never when locked,
 * offline or closed, so a password still hides every photo.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const base: Metadata = {
  title: "Your photos",
  description: "Photos from Julian Gigola.",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false, noimageindex: true } },
  referrer: "no-referrer",
};

// Metadata and the page read the gallery once per request.
const gallery = cache(async (id: string) => {
  const { env } = await getCloudflareContext({ async: true });
  return deliveryIn(env, id, (await headers()).get("cookie"));
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const g = await gallery(id);
  const v = "shut" in g ? null : deliveryView(g.p);
  const f = v?.finals.find((x) => x.id === v.cover);
  if (!f || "shut" in g) return base;
  const w = Math.min(THUMB_W, f.w);
  // Julian's three-frame card where the gallery has one (`DELIVERY_CARDS`), else the cover.
  const image = deliveryCardOf(g.p)
    ? { url: `/delivery/${id}/card`, width: DCARD.w, height: DCARD.h, alt: "" }
    : { url: `/delivery/${id}/f/${f.id}?w=${THUMB_W}`, width: w, height: Math.round((f.h * w) / f.w), alt: "" };
  return {
    ...base,
    openGraph: { title: "Your photos", description: "Photos from Julian Gigola.", images: [image] },
    twitter: { card: "summary_large_image", images: [image] },
  };
}

/** The client's first name from the lead the gallery mails, for the heading. Null with no lead, no name, or a lead that won't open. */
async function firstName(env: CloudflareEnv, email?: string): Promise<string | null> {
  const s = email && env.INBOX ? await sealerFor(env) : null;
  if (!s || !email) return null;
  const { lead } = await findLead(env.INBOX!, s, email).catch(() => ({ lead: null }));
  const w = lead?.name?.trim().split(/\s+/)[0] ?? "";
  return w && !w.includes("@") && w.length <= 24 ? w : null;
}

export default async function DeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await gallery(id);
  if ("shut" in g) return g.shut === "locked" ? <PassGate id={id} kind="photos" /> : <Shut offline={g.shut === "offline"} />;
  // The comp card data reaches the client only here, past the gate.
  const { env } = await getCloudflareContext({ async: true });
  // The page <title> and link preview stay "Your photos": others can see those.
  return <DeliveryGallery id={id} initial={deliveryView(g.p)} comp={compOf(g.p)} first={await firstName(env, g.p.email)} />;
}
