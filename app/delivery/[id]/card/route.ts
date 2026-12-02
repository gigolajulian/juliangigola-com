import { openDelivery } from "@/lib/proofs/delivery";
import { deliveryCard } from "@/lib/proofs/delivery-card";
import { logged } from "@/lib/utils";

/* The delivery's link-preview card (`deliveryCard`). Only while the delivery opens: never locked, offline or closed. */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await openDelivery(id, request.headers.get("cookie"));
  if (!g) return new Response("Not found", { status: 404 });
  const c = await deliveryCard(g.env, g.p, request.url).catch(logged("delivery card"));
  if (c === undefined) return new Response("Try again shortly", { status: 503, headers: { "retry-after": "5" } });
  if (!c) return new Response("Not found", { status: 404 });
  return new Response(c.body, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=3600",
      "x-robots-tag": "noindex, nofollow, noimageindex",
      etag: c.etag,
    },
  });
}
