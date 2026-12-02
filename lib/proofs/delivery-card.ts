/* ── a delivery's link preview ────────────────────────────────────
 * The site's share card ("three frames", lib/og/card.tsx) for a client's
 * finished photos: Julian's solo pick in the middle, two of him or the team
 * at work either side, and an overlay drawn at build (scrim, JG monogram,
 * the client's logo, "Your photos · Julian Gigola") over them. Cloudflare
 * Images composes it on the first fetch; the JPEG is kept in R2.
 * ─────────────────────────────────────────────────────────────── */

import { servedPreview } from "@/lib/proofs/delivery-serve";
import type { Proof } from "@/lib/proofs/proof-model";

/* shortcut: picks live here by Lightroom collection name (never shown to the client), not on the desk.
   Move them to the gallery record with a desk control once a second client wants one. */
export const DELIVERY_CARDS: Record<string, { overlay: string; frames: [string, string, string] }> = {
  // Paradox: stylist at work, the platinum profile solo, stylist at work (Julian, 2026-12-01).
  "PARADOX02 EDIT": { overlay: "/og/delivery-paradox.png", frames: ["86616345", "86818519", "86616187"] },
};

/** The card at 1.5x, as the site's cards are drawn: 1800x945, slots 597 + 6 + 594 + 6 + 597. */
export const DCARD = { w: 1800, h: 945, slots: [597, 594, 597], gap: 6 } as const;

export const deliveryCardOf = (p: Pick<Proof, "name" | "finals">) => {
  const c = DELIVERY_CARDS[p.name];
  return c && c.frames.every((id) => p.finals?.some((f) => f.id === id)) ? c : null;
};

const cardKey = (token: string, ids: string[]) => `delivery/${token}/card-${ids.join("-")}.v1.jpg`;

/** The kept card, to drop with any of its finals: it holds copies of them. */
export const deliveryCardKeys = (p: Pick<Proof, "token" | "name">, ids: string[]) => {
  const c = DELIVERY_CARDS[p.name];
  return c && c.frames.some((id) => ids.includes(id)) ? [cardKey(p.token, c.frames)] : [];
};

type Env = Pick<CloudflareEnv, "PROOFS" | "IMAGES" | "ASSETS">;
const asset = async (env: Env, src: string, origin: string) => {
  const r = await env.ASSETS.fetch(new URL(src, origin));
  if (!r.ok || !r.body) throw new Error(`${src} missing.`);
  return r.body;
};

/** The JPEG, kept in R2. Null when the gallery has no card or a frame is gone. */
export async function deliveryCard(env: Env, p: Pick<Proof, "token" | "name" | "finals">, origin: string) {
  const c = deliveryCardOf(p);
  if (!c) return null;
  const key = cardKey(p.token, c.frames);
  const kept = await env.PROOFS.get(key);
  if (kept) return { body: kept.body, etag: kept.httpEtag };
  const photos: Awaited<ReturnType<Env["PROOFS"]["get"]>>[] = await Promise.all(
    c.frames.map((id) => servedPreview(env, p.token, id, false)),
  );
  if (photos.some((o) => !o)) return null;
  const [base, overlay] = await Promise.all([asset(env, "/og/card-base.png", origin), asset(env, c.overlay, origin)]);
  let img = env.IMAGES.input(base);
  let left = 0;
  photos.forEach((o, i) => {
    const w = DCARD.slots[i];
    img = img.draw(env.IMAGES.input(o!.body).transform({ width: w, height: DCARD.h, fit: "cover", gravity: "auto" }), { left, top: 0 });
    left += w + DCARD.gap;
  });
  const out = await img.draw(env.IMAGES.input(overlay), { left: 0, top: 0 }).output({ format: "image/jpeg", quality: 86 });
  const bytes = await out.response().arrayBuffer();
  const put = await env.PROOFS.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
  return { body: new Response(bytes).body!, etag: put.httpEtag };
}
