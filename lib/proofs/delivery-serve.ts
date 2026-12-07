/* ── delivery downloads, outside Next ──────────────────────────────
 * Save (`/delivery/<id>/dl/<fid>`), Save for web (`/web/<fid>`) and Download all (`/delivery/<id>/zip`)
 * are answered by `worker.ts` before OpenNext: its wrapper copies every
 * response body into a plain stream, which drops the length (phones show
 * no progress) and enqueues without backpressure (a multi-GB zip would
 * queue in memory). So nothing here may import `@opennextjs/cloudflare`.
 * The Next routes call the same functions, for `next dev`.
 * ─────────────────────────────────────────────────────────────── */

import { sealerFor, type SealKeys } from "@/lib/seal";
import { finalKey, PREVIEW_W, THUMB_W, isFrameId, isStrongId, isToken, shotOrder, type Proof } from "@/lib/proofs/proof-model";
import { readPublic, shutReason } from "@/lib/proofs/proof-store";
import { crc32, uniqueNames, zipLayout } from "@/lib/proofs/zip";

declare global {
  /** Workers' own stream with a known length (R2 and a Content-Length need it). Not in this project's DOM types; Workers only, not `next dev`. */
  class FixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
    constructor(length: number);
  }
}

type Env = SealKeys & Pick<CloudflareEnv, "INBOX" | "PROOFS" | "IMAGES" | "DOWNLOAD_LIMIT" | "DOWNLOAD_LIMIT_GALLERY">;

/**
 * The gallery a delivery link opens, or null. By its public id only, and only a strong one (Send finals moves an old
 * Nov 11 id to a shoot id). Before Send finals Julian can look at it, as with proofs; after, it closes with the gallery.
 */
export async function deliveryIn(env: Env, id: string, cookie: string | null) {
  const seal = sealerFor(env);
  if (!isToken(id) || !isStrongId(id) || !env.INBOX || !env.PROOFS || !seal) return { shut: "closed" as const };
  const s = await seal;
  const p = await readPublic(env.INBOX, s, id);
  if (!p?.finals?.length) return { shut: "closed" as const };
  // Offline, the password, Archive and a Close by hand hold before Send finals too; only the clock running out waits for it.
  const why = await shutReason(p, cookie, env.LEADS_KEY);
  if (why === "offline" || why === "locked" || (why === "closed" && (p.deliveredAt || p.archivedAt || p.closedByHand)))
    return { shut: why, p };
  return { s, p };
}
/** `deliveryIn` for the routes that only serve: null whatever the reason. */
export async function openDeliveryIn(env: Env, id: string, cookie: string | null) {
  const g = await deliveryIn(env, id, cookie);
  return "shut" in g ? null : g;
}

export const finalOf = (p: Proof, id: string) => p.finals?.find((f) => f.id === id);

/** A download header: an ASCII fallback name and the real one. */
export const attachment = (name: string) =>
  `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

const PRIVATE = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow" };
const notFound = () => new Response("Not found", { status: 404 });

/* Range: a dropped download resumes where it stopped. One `bytes=` range only; a list, a bad header or an
   If-Range that no longer matches gets the whole file, as RFC 9110 allows. */
const RANGE = /^bytes=(\d*)-(\d*)$/;
type Span = { start: number; end: number };
/** The single range asked for within `size`, "all" for the whole file, or null when none of it exists (416). */
export function rangeOf(request: Request, size: number, etag: string | undefined): Span | "all" | null {
  const h = request.headers.get("range")?.trim();
  const m = h ? RANGE.exec(h) : null;
  const ifRange = request.headers.get("if-range");
  if (!m || (!m[1] && !m[2]) || (ifRange && ifRange !== etag)) return "all";
  if (!m[1]) {
    const n = Number(m[2]);
    return n > 0 && size > 0 ? { start: Math.max(0, size - n), end: size - 1 } : null;
  }
  const start = Number(m[1]);
  if (m[2] && Number(m[2]) < start) return "all";
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start < size ? { start, end } : null;
}
/** A request that picks up a download part way: not counted, so resuming never uses up the limit. */
const resuming = (request: Request) => {
  const m = RANGE.exec(request.headers.get("range")?.trim() ?? "");
  return Boolean(m && (m[1] === "" ? m[2] : Number(m[1]) > 0));
};
const unsatisfiable = (size: number, head: Record<string, string>) =>
  new Response(null, { status: 416, headers: { ...head, "content-range": `bytes */${size}` } });

/** 120 a minute per address, and 1200 per delivery from every address together. Resumes are free. */
async function tooManyDownloads(env: Env, request: Request, id: string) {
  if (resuming(request)) return null;
  const ok =
    (await env.DOWNLOAD_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" })).success &&
    (await env.DOWNLOAD_LIMIT_GALLERY.limit({ key: `dl:t:${id}` })).success;
  return ok ? null : new Response("Too many downloads. Wait a minute.", { status: 429, headers: { "retry-after": "60" } });
}

/** One stored file as a download: whole (200) or the asked range (206), always saying ranges work. */
async function fileResponse(request: Request, env: Env, key: string, o: { body: ReadableStream; size: number; httpEtag?: string }, head: Record<string, string>) {
  const h = { ...head, "accept-ranges": "bytes", ...(o.httpEtag ? { etag: o.httpEtag } : {}), ...PRIVATE };
  const r = rangeOf(request, o.size, o.httpEtag);
  if (r === "all") return new Response(o.body, { headers: { ...h, "content-length": String(o.size) } });
  await o.body.cancel();
  if (!r) return unsatisfiable(o.size, h);
  const part = await env.PROOFS.get(key, { range: { offset: r.start, length: r.end - r.start + 1 } });
  if (!part || part.size !== o.size) return notFound();
  return new Response(part.body, {
    status: 206,
    headers: { ...h, "content-length": String(r.end - r.start + 1), "content-range": `bytes ${r.start}-${r.end}/${o.size}` },
  });
}

/** One final, full size, as a download. R2's body knows its length. */
export async function finalResponse(request: Request, env: Env, id: string, fid: string) {
  const g = isFrameId(fid) ? await openDeliveryIn(env, id, request.headers.get("cookie")) : null;
  const f = g && finalOf(g.p, fid);
  if (!g || !f) return notFound();
  const busy = await tooManyDownloads(env, request, id);
  if (busy) return busy;
  const key = finalKey(g.p.token, fid);
  const o = await env.PROOFS.get(key);
  if (!o) return notFound();
  return fileResponse(request, env, key, o, { "content-type": "image/jpeg", "content-disposition": attachment(f.file) });
}

/** The 2000px and 800px copies, made once by Cloudflare Images and kept in R2. */
export async function previews(env: Pick<Env, "PROOFS" | "IMAGES">, token: string, id: string) {
  const full = await env.PROOFS.get(finalKey(token, id));
  if (!full) return null;
  const big = await (
    await env.IMAGES.input(full.body).transform({ width: PREVIEW_W, fit: "scale-down" }).output({ format: "image/jpeg", quality: 92 })
  )
    .response()
    .arrayBuffer();
  await env.PROOFS.put(finalKey(token, id, PREVIEW_W), big, { httpMetadata: { contentType: "image/jpeg" } });
  const small = await (
    await env.IMAGES.input(new Response(big).body!)
      .transform({ width: THUMB_W, fit: "scale-down" })
      .output({ format: "image/jpeg", quality: 82 })
  )
    .response()
    .arrayBuffer();
  await env.PROOFS.put(finalKey(token, id, THUMB_W), small, { httpMetadata: { contentType: "image/jpeg" } });
  return true;
}

/** A web copy of a final, made now if the upload could not. Never the full file. */
export async function servedPreview(env: Pick<Env, "PROOFS" | "IMAGES">, token: string, id: string, small: boolean) {
  const key = finalKey(token, id, small ? THUMB_W : PREVIEW_W);
  const kept = (await env.PROOFS.get(key)) ?? ((await previews(env, token, id)) && (await env.PROOFS.get(key)));
  return kept || null;
}

/** "Save for web": the 2000px copy the lightbox shows, as `<file> web.jpg`, with its length. */
export async function webResponse(request: Request, env: Env, id: string, fid: string) {
  const g = isFrameId(fid) ? await openDeliveryIn(env, id, request.headers.get("cookie")) : null;
  const f = g && finalOf(g.p, fid);
  if (!g || !f) return notFound();
  const busy = await tooManyDownloads(env, request, id);
  if (busy) return busy;
  const o = await servedPreview(env, g.p.token, fid, false).catch(() => undefined);
  if (o === undefined) return new Response("Try again shortly", { status: 503, headers: { "retry-after": "5" } });
  if (!o) return notFound();
  return fileResponse(request, env, finalKey(g.p.token, fid, PREVIEW_W), o, {
    "content-type": "image/jpeg",
    "content-disposition": attachment(webName(f.file)),
  });
}
export const webName = (file: string) => `${file.replace(/\.[a-z0-9]+$/i, "")} web.jpg`;

/* Download all (or one model's, `?m=`): every final in one stored zip, streamed from R2 with its exact length. Sizes and CRCs were
   recorded at upload, so the Worker only pipes bytes. A file that changed since is a broken download, never a wrong one. */
export async function zipResponse(request: Request, env: Env, id: string) {
  const g = await openDeliveryIn(env, id, request.headers.get("cookie"));
  if (!g) return notFound();
  const busy = await tooManyDownloads(env, request, id);
  if (busy) return busy;
  // `?m=M04`: one model's finals. Same stored bytes, so a model zip is as ready as the full one.
  const m = new URL(request.url).searchParams.get("m");
  const finals = shotOrder((g.p.finals ?? []).filter((f) => !m || f.model === m));
  if (!finals.length) return notFound();
  const names = uniqueNames(finals.map((f) => f.file));
  // A fixed date, not now: a resumed download must get the same header bytes as the start it continues.
  const stamp = new Date(g.p.deliveredAt ?? g.p.createdAt ?? 0);
  const when = Number.isNaN(stamp.getTime()) ? new Date(0) : stamp;
  const z = zipLayout(
    finals.map((f, i) => ({ name: names[i], size: f.bytes, crc: f.crc })),
    when,
  );
  // Same names, sizes, CRCs and date give the same bytes, so the tag hashes them.
  const sig = JSON.stringify([m, when.getTime(), finals.map((f, i) => [names[i], f.id, f.bytes, f.crc])]);
  const etag = `"z${crc32(new TextEncoder().encode(sig)).toString(16)}-${z.total}"`;
  const day = id.slice(0, 8);
  const h = {
    "content-type": "application/zip",
    "content-disposition": attachment(`Julian Gigola ${day.slice(0, 2)}-${day.slice(2, 4)}-${day.slice(4)}${m ? ` ${m}` : ""}.zip`),
    "accept-ranges": "bytes",
    etag,
    ...PRIVATE,
  };
  const r = rangeOf(request, z.total, etag);
  if (!r) return unsatisfiable(z.total, h);
  const { start, end } = r === "all" ? { start: 0, end: z.total - 1 } : r;
  // The archive as pieces at known offsets: headers from memory, each file from R2. A range takes only the overlapping slices.
  const parts: { at: number; len: number; mem?: Uint8Array; f?: (typeof finals)[number] }[] = [];
  let at = 0;
  for (const [i, f] of finals.entries()) {
    parts.push({ at, len: z.locals[i].length, mem: z.locals[i] });
    at += z.locals[i].length;
    parts.push({ at, len: f.bytes, f });
    at += f.bytes;
  }
  parts.push({ at, len: z.tail.length, mem: z.tail });
  const out = new FixedLengthStream(end - start + 1);
  const pump = async () => {
    for (const s of parts) {
      const lo = Math.max(start, s.at) - s.at,
        hi = Math.min(end, s.at + s.len - 1) - s.at;
      if (hi < lo) continue;
      if (s.mem) {
        const w = out.writable.getWriter();
        await w.write(s.mem.subarray(lo, hi + 1));
        w.releaseLock();
        continue;
      }
      const f = s.f!;
      const key = finalKey(g.p.token, f.id);
      const whole = lo === 0 && hi === s.len - 1;
      const o = await (whole ? env.PROOFS.get(key) : env.PROOFS.get(key, { range: { offset: lo, length: hi - lo + 1 } }));
      if (!o || o.size !== f.bytes) throw new Error(`final ${f.id} missing or changed`);
      await o.body.pipeTo(out.writable, { preventClose: true });
    }
    await out.writable.close();
  };
  pump().catch((e) => {
    console.error("delivery zip", id, String(e)); // the id, never the gallery's access key
    out.writable.abort(e).catch(() => undefined);
  });
  return new Response(out.readable, {
    status: r === "all" ? 200 : 206,
    headers: {
      ...h,
      "content-length": String(end - start + 1),
      ...(r === "all" ? {} : { "content-range": `bytes ${start}-${end}/${z.total}` }),
    },
  });
}

const DOWNLOAD = /^\/delivery\/([^/]+)\/(?:zip|(dl|web)\/([^/]+))\/?$/;

/** The worker entry's hook: a download response for these three paths, or null for Next. */
export function deliveryDownload(request: Request, env: Env) {
  if (request.method !== "GET") return null;
  const m = DOWNLOAD.exec(new URL(request.url).pathname);
  if (!m) return null;
  let id: string, fid: string | undefined;
  try {
    id = decodeURIComponent(m[1]);
    fid = m[3] === undefined ? undefined : decodeURIComponent(m[3]);
  } catch {
    return Promise.resolve(new Response("Not found", { status: 404 })); // a broken %-escape is a bad link, not a server error
  }
  return fid === undefined
    ? zipResponse(request, env, id)
    : m[2] === "web"
      ? webResponse(request, env, id, fid)
      : finalResponse(request, env, id, fid);
}
