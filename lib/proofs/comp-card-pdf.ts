/* ── a comp card as a print PDF ───────────────────────────────────
 * Vector type (the site's faces embedded, subset), each photo the final's
 * 2000px copy: 2000 × 2667 holds 300 dpi up to a 6.6 in wide slot, wider
 * than any slot here, so the 40-60 MB originals never enter the Worker.
 * Cards whose photos run off the edge get 1/8 in bleed around the trim.
 * ─────────────────────────────────────────────────────────────── */

import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setCharacterSpacing,
  type PDFFont,
  type PDFImage,
} from "pdf-lib";
import { LAYOUTS, textOf, type CompData, type CompOpts, type Layout, type LayoutKey } from "@/lib/proofs/comp-card";

export type CompFonts = { d500: Uint8Array; d900: Uint8Array; m500: Uint8Array };
const BLEED = 9;

const color = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

/**
 * A JPEG without its metadata, so nothing from the source file rides into the card: EXIF and XMP (APP1),
 * Content Credentials / C2PA (APP11 JUMBF, Photoshop writes them), Photoshop's block (APP13), other APPn
 * and comments. Keeps JFIF (APP0), the colour profile (APP2 ICC_PROFILE) and Adobe's colour flag (APP14).
 */
export function cleanJpeg(b: Uint8Array): Uint8Array {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1];
    if (m === 0xff) {
      i++; // fill byte
      continue;
    }
    if (m === 0xda) break; // start of scan: the rest is the picture
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    const app = m >= 0xe0 && m <= 0xef;
    const icc = m === 0xe2 && String.fromCharCode(...b.subarray(i + 4, i + 15)) === "ICC_PROFILE";
    if (!(m === 0xfe || (app && m !== 0xe0 && m !== 0xee && !icc))) keep.push(b.subarray(i, end));
    i = end;
  }
  keep.push(b.subarray(i));
  const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0));
  let at = 0;
  for (const k of keep) out.set(k, (at += k.length) - k.length);
  return out;
}

/** `photos[i]` is the JPEG for slot i, in the layout's slot order. */
export async function compPdf(k: LayoutKey, photos: Uint8Array[], fonts: CompFonts, d: CompData, o: CompOpts) {
  const l = LAYOUTS[k] as Layout;
  const [W, H] = l.size;
  const b = l.bleed ? BLEED : 0;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${d.name} comp card`);
  pdf.setAuthor("Julian Gigola");
  pdf.setCreator("juliangigola.com");
  pdf.setProducer("juliangigola.com");
  const [d500, d900, m500] = await Promise.all([fonts.d500, fonts.d900, fonts.m500].map((f) => pdf.embedFont(f, { subset: true })));
  const face = (f: "d" | "m", wt: 500 | 900): PDFFont => (f === "m" ? m500 : wt === 900 ? d900 : d500);
  // One embed per distinct file, though a client may put a photo in two slots.
  const seen = new Map<Uint8Array, Promise<PDFImage>>();
  const image = (bytes: Uint8Array) => seen.get(bytes) ?? seen.set(bytes, pdf.embedJpg(cleanJpeg(bytes))).get(bytes)!;
  let slot = 0;
  for (const els of l.pages) {
    const page = pdf.addPage([W + 2 * b, H + 2 * b]);
    if (b) {
      page.setTrimBox(b, b, W, H);
      page.setBleedBox(0, 0, W + 2 * b, H + 2 * b);
    }
    page.drawRectangle({ x: 0, y: 0, width: W + 2 * b, height: H + 2 * b, color: color(l.bg ?? "#ffffff") });
    for (const e of els) {
      if (e.t === "p") {
        // A slot on the trim edge runs on into the bleed; the photo covers it from the centre, so what shows inside the trim is still 3:4.
        const x0 = e.x <= 0 ? -b : e.x,
          y0 = e.y <= 0 ? -b : e.y,
          x1 = e.x + e.w >= W ? W + b : e.x + e.w,
          y1 = e.y + e.h >= H ? H + b : e.y + e.h;
        const img = await image(photos[slot++]);
        const s = Math.max(e.w / img.width, e.h / img.height);
        const iw = img.width * s,
          ih = img.height * s;
        const cx = b + e.x + e.w / 2,
          cy = b + H - (e.y + e.h / 2);
        page.pushOperators(pushGraphicsState(), rectangle(b + x0, b + H - y1, x1 - x0, y1 - y0), clip(), endPath());
        page.drawImage(img, { x: cx - iw / 2, y: cy - ih / 2, width: iw, height: ih });
        page.pushOperators(popGraphicsState());
        continue;
      }
      const t = textOf(e, d, o);
      if (!t) continue;
      const font = face(e.f, e.wt);
      const sp = e.tr * e.s;
      const w = font.widthOfTextAtSize(t, e.s) + sp * (t.length - 1);
      const x = e.a === "r" ? e.x - w : e.a === "c" ? e.x - w / 2 : e.x;
      page.pushOperators(setCharacterSpacing(sp));
      page.drawText(t, { x: b + x, y: b + H - e.y, size: e.s, font, color: color(e.c) });
      page.pushOperators(setCharacterSpacing(0));
    }
  }
  return pdf.save();
}
