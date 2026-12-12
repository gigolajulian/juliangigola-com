/* ── a comp card page as a print JPEG ─────────────────────────────
 * Client only. Draws one page of a layout on a canvas at 300 dpi from the
 * same numbers as the PDF: the PDF's fonts (/fonts/comp), photos covered
 * into their 3:4 slots, text set glyph by glyph with the PDF's tracking.
 * Trim size, no bleed. The file says 300 dpi, so it opens at print size.
 * ─────────────────────────────────────────────────────────────── */

import { LAYOUTS, textOf, type CompData, type CompOpts, type Layout, type LayoutKey } from "@/lib/proofs/comp-card";

export const DPI = 300;
const FACES = [
  ["CompD500", "InterTight-500"],
  ["CompD900", "InterTight-900"],
  ["CompM", "IBMPlexMono-500"],
] as const;
let fonts: Promise<void> | null = null;
const loadFonts = () =>
  (fonts ??= Promise.all(
    FACES.map(async ([family, file]) => {
      document.fonts.add(await new FontFace(family, `url(/fonts/comp/${file}.ttf)`).load());
    }),
  ).then(
    () => undefined,
    (e) => {
      fonts = null; // a failed load may work on the next tap
      throw e;
    },
  ));

const photo = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error("A photo did not load."));
    i.src = src;
  });

/** Sets a JFIF header's density to 300 dpi; a JPEG without one is left as it is. */
export function at300(b: Uint8Array): Uint8Array {
  if (b[2] === 0xff && b[3] === 0xe0 && String.fromCharCode(...b.slice(6, 10)) === "JFIF") {
    b[13] = 1;
    b[14] = b[16] = DPI >> 8;
    b[15] = b[17] = DPI & 0xff;
  }
  return b;
}

/** Page `page` of layout `k` as a JPEG. `picks` are final ids for every slot of the layout, front first; `src` gives a 2000px copy. */
export async function compJpeg(k: LayoutKey, page: number, picks: string[], d: CompData, o: CompOpts, src: (id: string) => string) {
  await loadFonts();
  const l = LAYOUTS[k] as Layout;
  const [W, H] = l.size;
  const s = DPI / 72;
  const c = document.createElement("canvas");
  c.width = Math.round(W * s);
  c.height = Math.round(H * s);
  const x = c.getContext("2d")!;
  x.scale(s, s);
  x.fillStyle = l.bg ?? "#ffffff";
  x.fillRect(0, 0, W, H);
  const before = l.pages
    .slice(0, page)
    .flat()
    .filter((e) => e.t === "p").length;
  const els = l.pages[page];
  const imgs = await Promise.all(els.filter((e) => e.t === "p").map((_, j) => photo(src(picks[before + j]))));
  let j = 0;
  for (const e of els) {
    if (e.t === "p") {
      const img = imgs[j++];
      const r = Math.max(e.w / img.naturalWidth, e.h / img.naturalHeight);
      const iw = img.naturalWidth * r,
        ih = img.naturalHeight * r;
      x.save();
      x.beginPath();
      x.rect(e.x, e.y, e.w, e.h);
      x.clip();
      x.drawImage(img, e.x + (e.w - iw) / 2, e.y + (e.h - ih) / 2, iw, ih);
      x.restore();
      continue;
    }
    const t = textOf(e, d, o);
    if (!t) continue;
    x.font = `${e.s}px ${e.f === "m" ? "CompM" : e.wt === 900 ? "CompD900" : "CompD500"}`;
    x.fillStyle = e.c;
    // Glyph by glyph, like the PDF's character spacing: tracking after each one, the width counted the same way.
    const sp = e.tr * e.s;
    const chars = [...t];
    const ws = chars.map((ch) => x.measureText(ch).width);
    const w = ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1);
    let cx = e.a === "r" ? e.x - w : e.a === "c" ? e.x - w / 2 : e.x;
    chars.forEach((ch, i) => {
      x.fillText(ch, cx, e.y);
      cx += ws[i] + sp;
    });
  }
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("No JPEG."))), "image/jpeg", 0.92));
  return new Blob([at300(new Uint8Array(await blob.arrayBuffer())) as BlobPart], { type: "image/jpeg" });
}
