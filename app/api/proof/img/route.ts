import { gated, param } from "@/lib/proofs/desk-api";
import { isFrameId, isToken } from "@/lib/proofs/proof-model";
import { readProof } from "@/lib/proofs/proof-store";
import { servedSize } from "@/lib/proofs/watermark";
import { servedPreview } from "@/lib/proofs/delivery-serve";
import { logged } from "@/lib/utils";

/* GET /api/proof/img?token=X&id=Y[&final=1]: the desk's own small copy of a frame or a final.
   Behind the admin gate, so it shows while the client's link is closed, offline or behind a password. */

export const dynamic = "force-dynamic";

export const GET = gated(async (g, request) => {
  const token = param(request, "token"),
    id = param(request, "id");
  if (!isToken(token) || !isFrameId(id)) return new Response("Not found", { status: 404 });
  const p = await readProof(g.kv, g.s, token).catch(logged("desk image read", token));
  if (p === undefined) return new Response("Try again shortly", { status: 503, headers: { "retry-after": "5" } });
  const final = param(request, "final") === "1";
  if (!p || !(final ? p.finals?.some((f) => f.id === id) : p.frames.some((f) => f.id === id)))
    return new Response("Not found", { status: 404 });
  const o = await (final ? servedPreview(g.env, p.token, id, true) : servedSize(g.env, p, id, request.url, true)).catch(
    logged("desk image", token),
  );
  if (o === undefined) return new Response("Try again shortly", { status: 503, headers: { "retry-after": "5" } });
  if (!o) return new Response("Not found", { status: 404 });
  return new Response(o.body, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "private, max-age=3600",
      // The browser keeps the copy per sign-in: a request without one never gets it from cache.
      vary: "cookie, cf-access-jwt-assertion",
      "x-robots-tag": "noindex",
    },
  });
});
