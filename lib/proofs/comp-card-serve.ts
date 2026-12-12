/* ── comp card downloads ──────────────────────────────────────────
 * GET  /delivery/<id>/comp/<L>: Julian's picks for layout L, made once and
 *      kept in R2 beside the finals.
 * POST /delivery/<id>/comp/<L>: the client's own card from the builder
 *      (photos, email, Instagram, credit and date on or off), made each time.
 *      A POST body, so his email never sits in a URL or a log.
 * ─────────────────────────────────────────────────────────────── */

import { cleanField, isLayout, slotsOf, type CompOpts, type LayoutKey } from "@/lib/proofs/comp-card";
import { compOf, type Comp } from "@/lib/proofs/comp-card-data";
import { compPdf, type CompFonts } from "@/lib/proofs/comp-card-pdf";
import { attachment, finalOf, servedPreview, tooManyDownloads } from "@/lib/proofs/delivery-serve";
import { outbound } from "@/lib/net";
import { isFrameId, type Proof } from "@/lib/proofs/proof-model";
import { crc32 } from "@/lib/proofs/zip";

type Env = Parameters<typeof tooManyDownloads>[0] & Pick<CloudflareEnv, "ASSETS">;
const FONTS = { d500: "InterTight-500", d900: "InterTight-900", m500: "IBMPlexMono-500" } as const;

async function fonts(env: Env, origin: string): Promise<CompFonts> {
  const get = async (name: string) => {
    const url = new URL(`/fonts/comp/${name}.ttf`, origin);
    let r = env.ASSETS ? await env.ASSETS.fetch(url) : null;
    if (!r?.ok) r = await outbound(url); // `next dev`'s ASSETS stand-in has no public files
    if (!r.ok) throw new Error(`${name} missing`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const [d500, d900, m500] = await Promise.all(Object.values(FONTS).map(get));
  return { d500, d900, m500 };
}

async function render(env: Env, p: Proof, c: Comp, k: LayoutKey, ids: string[], o: CompOpts, origin: string) {
  const photos = await Promise.all(
    ids.map(async (id) => {
      const obj = await servedPreview(env, p.token, id, false);
      if (!obj) throw new Error(`final ${id} has no web copy`);
      return new Uint8Array(await obj.arrayBuffer());
    }),
  );
  return new Uint8Array(await compPdf(k, photos, await fonts(env, origin), c, o)); // ArrayBuffer-backed, as a Response body wants
}

const fileName = (c: Comp, k: LayoutKey) =>
  `${c.name.replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase())} comp card ${k}.pdf`;
const pdfHeaders = (c: Comp, k: LayoutKey, n: number) => ({
  "content-type": "application/pdf",
  "content-disposition": attachment(fileName(c, k)),
  "content-length": String(n),
  "cache-control": "private, no-store",
  "x-robots-tag": "noindex, nofollow",
});

/** Julian's card for layout k. Kept in R2; the key holds each photo's CRC, so a republished edit makes a new one. */
export async function readyComp(request: Request, env: Env, p: Proof, id: string, k: string) {
  const c = compOf(p);
  if (!c || !isLayout(k)) return new Response("Not found", { status: 404 });
  const busy = await tooManyDownloads(env, request, id);
  if (busy) return busy;
  const ids = c.picks[k];
  // Text and photos both: an edit to the card data or a republished final makes a new card.
  const sig = JSON.stringify([k, { ...c, picks: undefined }, ids.map((f) => [f, finalOf(p, f)?.crc])]);
  // shortcut: a card whose final was removed stays in R2 until the gallery goes; small, and never served once its final is gone.
  const key = `delivery/${p.token}/comp-${k}-${crc32(new TextEncoder().encode(sig)).toString(16)}.v2.pdf`; // v2: smaller credit; bump when the layouts change
  const kept = await env.PROOFS.get(key);
  if (kept) return new Response(kept.body, { headers: pdfHeaders(c, k, kept.size) });
  const bytes = await render(env, p, c, k, ids, { email: c.email, ig: c.ig, credit: true, date: true }, request.url);
  await env.PROOFS.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
  return new Response(bytes, { headers: pdfHeaders(c, k, bytes.length) });
}

/** The builder's card: every photo must be one of this delivery's finals, one per slot. */
export async function customComp(request: Request, env: Env, p: Proof, id: string, k: string) {
  const c = compOf(p);
  if (!c || !isLayout(k)) return new Response("Not found", { status: 404 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const ids = body?.photos;
  if (
    !Array.isArray(ids) ||
    ids.length !== slotsOf(k).length ||
    !ids.every((f) => typeof f === "string" && isFrameId(f) && finalOf(p, f))
  )
    return new Response("Pick a photo for every slot.", { status: 400 });
  const busy = await tooManyDownloads(env, request, id);
  if (busy) return busy;
  const o: CompOpts = { email: cleanField(body!.email), ig: cleanField(body!.ig), credit: body!.credit !== false, date: body!.date !== false };
  const bytes = await render(env, p, c, k, ids as string[], o, request.url);
  return new Response(bytes, { headers: pdfHeaders(c, k, bytes.length) });
}
