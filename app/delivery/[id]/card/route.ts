import { openDelivery } from "@/lib/proofs/delivery";
import { servedPreview } from "@/lib/proofs/delivery-serve";
import { DELIVERY_CARD, previewFinal } from "@/lib/proofs/proof-model";
import { logged } from "@/lib/utils";

/* The delivery's link-preview image: a 1200x630 crop of its first five-star final, from the 2000px copy.
   No cookie is read, so a gallery behind a password or offline has no card. `?f=` only makes a new pick a new URL. */
export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await openDelivery(id, null);
  const f = g && previewFinal(g.p);
  if (!g || !f) return new Response("Not found", { status: 404 });
  // shortcut: cropped on every fetch (apps fetch a card once and the hour's cache covers the rest), keep it in R2 if this shows up in Images usage
  const out = await (async () => {
    const o = await servedPreview(g.env, g.p.token, f.id, false);
    return (
      o &&
      (
        await g.env.IMAGES.input(o.body)
          .transform({ ...DELIVERY_CARD, fit: "cover", gravity: "auto" })
          .output({ format: "image/jpeg", quality: 86 })
      ).response()
    );
  })().catch(logged("delivery card"));
  if (out === undefined) return new Response("Try again shortly", { status: 503, headers: { "retry-after": "5" } });
  if (!out) return new Response("Not found", { status: 404 });
  return new Response(out.body, {
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600", "x-robots-tag": "noindex, nofollow, noimageindex" },
  });
}
