import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { Sharp } from "sharp";
import framing from "@/lib/og/framing.json";
import picks from "@/lib/og/picks.json";
import type { Frame } from "@/lib/work/work-types";

/* The share card (1200x630), "three frames" (Julian, 2026-12-01): the cover
   in the middle third, where every square crop lands, a portrait either
   side, and the JG monogram, the title and one line centred on a dark scrim
   at the foot. A landscape cover runs alone, full bleed; no frames is type
   only. Rendered at build time, so the fonts and photographs are read from disk. */

export const CARD_SIZE = { width: 1200, height: 630 };
export const CARD_TYPE = "image/jpeg";
/** The site wordmark: mixed case, set tight, as in the header. */
const WORDMARK = "Julian Gigola";
const portrait = (f: Frame) => f.height > f.width;

/* Loaded only when a card is drawn, at build. A page rendered per request on
   the Worker (/book reads its query) still imports this file for its card's
   size and alt, and sharp cannot load there: a top-level import took /book down. */
const loadSharp = () => import("sharp").then((m) => m.default);

/** The frames a card shows, cover first: a landscape cover alone, else the
    cover and the next two portraits (from the first eight of the pool, then
    `spare`). Fewer than two to go beside it: the cover alone. */
export const pickFrames = (pool: Frame[], spare: Frame[] = []): Frame[] => {
  const [first, ...rest] = pool;
  if (!first) return [];
  if (!portrait(first)) return [first];
  const seen = new Set([first.src]);
  const sides = [...rest.slice(0, 8), ...spare].filter((f) => portrait(f) && !seen.has(f.src) && !!seen.add(f.src)).slice(0, 2);
  return sides.length === 2 ? [first, ...sides] : [first];
};

/* Hand framing, from the Reframe page: where the middle of the slot falls on
   the photograph (x, y as fractions) and how far it is zoomed in (1 = filled). */
const FRAMING = framing as Record<string, { x: number; y: number; z: number }>;

/* Cropped to its slot at 1.5x with Lanczos, centred on the subject (from the top in a wide slot, where the face is), so the
   renderer never has to resample a 2500px photograph itself. */
const dataUri = async (key: string, src: string, w: number, h: number): Promise<{ uri: string; x: number; y: number }> => {
  const sharp = await loadSharp();
  const [tw, th] = [Math.round(w * 1.5), Math.round(h * 1.5)];
  const file = join(process.cwd(), "public", src);
  const jpeg = async (img: Sharp) =>
    `data:image/jpeg;base64,${(await img.jpeg({ quality: 92, mozjpeg: true }).toBuffer()).toString("base64")}`;
  const hand = FRAMING[`${key}|${src}`];
  if (hand) {
    const { width: iw = 1, height: ih = 1 } = await sharp(file).metadata();
    const k = Math.max(tw / iw, th / ih) * Math.max(1, hand.z);
    const [sw, sh] = [Math.max(tw, Math.round(iw * k)), Math.max(th, Math.round(ih * k))];
    const big = await sharp(file).resize(sw, sh, { kernel: "lanczos3" }).toBuffer();
    const left = Math.max(0, Math.min(sw - tw, Math.round(hand.x * sw - tw / 2)));
    const top = Math.max(0, Math.min(sh - th, Math.round(hand.y * sh - th / 2)));
    return { uri: await jpeg(sharp(big).extract({ left, top, width: tw, height: th })), x: (left + tw / 2) / sw, y: (top + th / 2) / sh };
  }
  if (w > h * 0.9) {
    // A tall photograph in a wide slot: scale to the width and take the window
    // from just under the top, which holds the head and the chin.
    const scaled = await sharp(file).resize(tw, null, { kernel: "lanczos3" }).toBuffer({ resolveWithObject: true });
    if (scaled.info.height > th) {
      const top = Math.round((scaled.info.height - th) * 0.07);
      return {
        uri: await jpeg(sharp(scaled.data).extract({ left: 0, top, width: tw, height: th })),
        x: 0.5,
        y: (top + th / 2) / scaled.info.height,
      };
    }
  }
  const fit = await sharp(file).resize(null, th, { kernel: "lanczos3" }).toBuffer({ resolveWithObject: true });
  if (fit.info.width > tw) {
    // Cropping the sides: centre the window on the subject, found as the pixels
    // furthest from the picture's median colour.
    const { data, info } = await sharp(fit.data).resize(48, 48, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const med = [0, 1, 2].map(
      (c) => [...Array(info.width * info.height).keys()].map((i) => data[i * 3 + c]).sort((x, y) => x - y)[(info.width * info.height) >> 1],
    );
    const col = Array(info.width).fill(0);
    for (let i = 0; i < info.width * info.height; i++) {
      const d = Math.hypot(data[i * 3] - med[0], data[i * 3 + 1] - med[1], data[i * 3 + 2] - med[2]);
      col[i % info.width] += d * d;
    }
    const total = col.reduce((x, y) => x + y, 0);
    // The middle of the span that holds 84% of the subject, so a group of
    // people is framed whole rather than weighted toward its heavier side.
    const at = (q: number) => {
      let acc = 0;
      for (let x = 0; x < col.length; x++) {
        acc += col[x];
        if (acc >= total * q) return (x + 0.5) / col.length;
      }
      return 0.5;
    };
    const cx = total ? (at(0.08) + at(0.92)) / 2 : 0.5;
    const left = Math.max(0, Math.min(fit.info.width - tw, Math.round(cx * fit.info.width - tw / 2)));
    return {
      uri: await jpeg(sharp(fit.data).extract({ left, top: 0, width: tw, height: th })),
      x: (left + tw / 2) / fit.info.width,
      y: 0.5,
    };
  }
  return {
    uri: await jpeg(sharp(file).resize(tw, th, { fit: "cover", position: sharp.strategy.attention, kernel: "lanczos3" })),
    x: 0.5,
    y: 0.5,
  };
};

const font = (name: string) => readFile(join(process.cwd(), "lib/og-fonts", name));

/** A client's mark from `assets/clients/`, as a light PNG for the dark panel,
    or null when it is not a transparent mark (a logo on its own tile). */
export const clientMark = async (file: string): Promise<string | null> => {
  const sharp = await loadSharp();
  const src = await readFile(join(process.cwd(), "assets/clients", file));
  const { data, info } = await sharp(src, { density: 300 }).trim().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let min = 255,
    sum = 0,
    n = 0;
  for (let i = 0; i < data.length; i += 4) {
    min = Math.min(min, data[i + 3]);
    if (data[i + 3] > 128) {
      sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
      n++;
    }
  }
  if (min > 250 || !n) return null;
  let img = sharp(data, { raw: info });
  if (sum / n < 128) img = img.negate({ alpha: false });
  const png = await img.resize(480, 165, { fit: "inside", kernel: "lanczos3" }).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
};

/** Frames from public/ paths, sized from the files. */
export const framesOf = (srcs: string[]) =>
  Promise.all(
    srcs.map(async (src) => {
      const m = await (await loadSharp())(join(process.cwd(), "public", src)).metadata();
      return { src, width: m.width ?? 1, height: m.height ?? 1, alt: "", color: "#0b0b0a" };
    }),
  );

export type Card = {
  /** Keys Julian's picks and framing with the title ("kicker|title"); not drawn. */
  kicker: string;
  title: string;
  /** The one line under the title. */
  byline?: string;
  frames: Frame[];
  /** Portraits to go beside the cover when the frames run short. */
  spare?: Frame[];
  /** Show these frames as given (cover first), without picking. */
  exact?: boolean;
  /** The client's mark (`clientMark`), set in place of the title. */
  mark?: string | null;
  /** Only the scrim and lockup, as a transparent PNG, for a card composed later (a delivery's, `lib/proofs/delivery-card.ts`). */
  overlay?: boolean;
};

/* Photos Julian picked on the Reframe page, by "kicker|title": cover first. */
const PICKS = picks as Record<string, string[]>;

/** The JG monogram (logo/kit/icon.svg) without its tile. */
const MONOGRAM =
  "M546 20Q403 20 278.0 -30.0Q153 -80 76.5 -187.0Q0 -294 0 -466V-472H404V-466Q404 -410 421.0 -371.5Q438 -333 470.0 -313.5Q502 -294 546 -294Q591 -294 622.5 -313.5Q654 -333 670.0 -372.0Q686 -411 686 -468V-1490H1084V-468Q1084 -323 1018.5 -213.0Q953 -103 832.0 -41.5Q711 20 546 20ZM1829.12 20Q1612.12 20 1447.62 -72.5Q1283.12 -165 1191.12 -336.0Q1099.12 -507 1099.12 -742Q1099.12 -988 1197.62 -1159.5Q1296.12 -1331 1461.12 -1420.5Q1626.12 -1510 1827.12 -1510Q1959.12 -1510 2072.62 -1472.5Q2186.12 -1435 2274.12 -1366.0Q2362.12 -1297 2415.62 -1203.5Q2469.12 -1110 2481.12 -998H2073.12Q2064.12 -1036 2043.62 -1066.0Q2023.12 -1096 1992.62 -1116.5Q1962.12 -1137 1922.62 -1147.5Q1883.12 -1158 1835.12 -1158Q1734.12 -1158 1662.12 -1109.5Q1590.12 -1061 1552.62 -969.0Q1515.12 -877 1515.12 -748Q1515.12 -617 1551.12 -524.0Q1587.12 -431 1657.62 -381.5Q1728.12 -332 1833.12 -332Q1925.12 -332 1986.62 -359.0Q2048.12 -386 2078.62 -435.5Q2109.12 -485 2109.12 -552L2179.12 -544H1839.12V-832H2499.12V-626Q2499.12 -422 2413.12 -277.5Q2327.12 -133 2175.62 -56.5Q2024.12 20 1829.12 20Z";

/* Under the lockup, so the line holds 4.5:1 over a white seamless (the Photo Is Always Night rule). */
const SCRIM = "linear-gradient(to bottom, rgba(10,10,9,0) 0%, rgba(10,10,9,0.55) 45%, rgba(10,10,9,0.92) 100%)";

/* Slots, left to right: a side, the cover, a side (398 + 4 + 396 + 4 + 398). */
const SLOTS = [398, 396, 398];
const GAP = 4;
const H = 630;

export async function renderCard({
  kicker,
  title: raw,
  byline = WORDMARK,
  frames: given,
  spare = [],
  exact: givenExact,
  mark,
  overlay,
}: Card) {
  const picked = PICKS[`${kicker}|${raw}`];
  const frames = picked?.length ? await framesOf(picked) : given;
  // Three hand picks are the card as given; fewer keep their order and the page's own frames fill the sides.
  const exact = (picked?.length ? true : givenExact) && frames.length >= 3;
  const isMark = raw === WORDMARK;
  const title = isMark ? raw : raw.toUpperCase();
  const chosen = exact ? frames.slice(0, 3) : pickFrames(picked?.length ? [...frames, ...given] : frames, spare);
  const three = chosen.length === 3;
  const shown = three ? [chosen[1], chosen[0], chosen[2]] : chosen.slice(0, 1); // the cover in the middle
  const widths = three ? SLOTS : [1200];
  const crops = await Promise.all(shown.map((f, i) => dataUri(`${kicker}|${raw}`, f.src, widths[i], H)));
  const [black, mono] = await Promise.all([font("InterTight-900.ttf"), font("IBMPlexMono-500.ttf")]);
  const has = overlay || shown.length > 0;
  const ground = overlay ? "transparent" : "#0b0a09";
  // One line, fitted to the square-safe middle (560px) or, type only, most of the card.
  const room = has ? 560 : 1000;
  const size = Math.max(40, Math.min(has ? 92 : 110, Math.floor(room / (title.length * (isMark ? 0.5 : 0.62)))));

  const res = new ImageResponse(
    <div style={{ display: "flex", width: 1800, height: 945, background: ground }}>
      <div
        style={{
          display: "flex",
          position: "relative",
          width: 1200,
          height: H,
          background: ground,
          color: "#f2f1ee",
          fontFamily: "Plex",
          transform: "scale(1.5)",
          transformOrigin: "top left",
        }}
      >
        {crops.map((c, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={i}
            src={c.uri}
            alt=""
            width={widths[i]}
            height={H}
            style={{ width: widths[i], height: H, objectFit: "cover", marginLeft: i ? GAP : 0 }}
          />
        ))}
        {has ? (
          <div style={{ display: "flex", position: "absolute", left: 0, right: 0, bottom: 0, height: 300, backgroundImage: SCRIM }} />
        ) : null}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            position: "absolute",
            left: 0,
            right: 0,
            ...(has ? { bottom: 40 } : { top: 0, bottom: 0, justifyContent: "center" }),
          }}
        >
          <svg viewBox="0 -1530 2520 1570" width={48} height={30} style={{ marginBottom: 18 }}>
            <path d={MONOGRAM} fill="#f2f1ee" />
          </svg>
          {mark ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mark} alt="" style={{ maxWidth: 360, maxHeight: 110, objectFit: "contain" }} />
          ) : (
            <div
              style={{
                display: "flex",
                fontFamily: "Tight",
                fontSize: size,
                lineHeight: 0.92,
                letterSpacing: -size * (isMark ? 0.05 : 0.03),
                whiteSpace: "nowrap",
              }}
            >
              {title}
            </div>
          )}
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              textAlign: "center",
              maxWidth: 560,
              marginTop: 14,
              fontSize: 22,
              color: "#bdbbb5",
            }}
          >
            {byline}
          </div>
        </div>
      </div>
    </div>,
    {
      width: 1800,
      height: 945,
      fonts: [
        { name: "Tight", data: black, weight: 900, style: "normal" },
        { name: "Plex", data: mono, weight: 500, style: "normal" },
      ],
    },
  );
  if (overlay) return res;
  // JPEG, not the PNG satori makes: 2 MB a card across 130 projects filled the build output (Vercel failed) and is heavy for a share preview.
  const jpeg = await (
    await loadSharp()
  )(Buffer.from(await res.arrayBuffer()))
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
  const out = new Response(new Uint8Array(jpeg), {
    headers: { "content-type": CARD_TYPE, "cache-control": res.headers.get("cache-control") ?? "" },
  });
  // Dev only: the slots, for the Reframe page to draw.
  if (process.env.NODE_ENV === "development") {
    out.headers.set("x-card-key", encodeURIComponent(`${kicker}|${raw}`));
    out.headers.set(
      "x-card-slots",
      JSON.stringify(
        shown.map((f, i) => ({ src: f.src, w: Math.round(widths[i]), h: H, x: +crops[i].x.toFixed(3), y: +crops[i].y.toFixed(3) })),
      ),
    );
  }
  return out;
}
