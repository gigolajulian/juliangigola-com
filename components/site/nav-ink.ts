"use client";

import { dsOn } from "@/lib/flags/ds";
import { homefix } from "@/lib/flags/homefix";
import * as React from "react";
import { plainSrc } from "@/image-loader";
import { qflag } from "@/lib/flags/query";
import { primeGpu } from "./gpu-prime";

/* Fewer looks for the same ink. On since Julian saw the recording (2026-12-15, "Take it live. It's good."). Off switch:
   NEXT_PUBLIC_NAV_INK_LITE=0 at build; `?ink=0` shows the old behavior for the tab.
   A photo that lands away from the bar starts no look, one that lands under it gets two looks, not the 1.1s tail;
   the tail skips a look when nothing scrolled since the last one (off the hero, where nothing glides). */
const inkLite = () => process.env.NEXT_PUBLIC_NAV_INK_LITE !== "0" && !qflag("ink", "0");

/* The header (app/styles/navfx.css):
   1. `data-navtop` on the root while the bar has no ground: the top of a page, and on the homepage for as long
      as the hero shows.
   2. Each word in the bar is white or black, whichever reads better over what is under it (photo, film or page,
      with the bar's veil on top once it is on). Pixels come from a small copy of each photo, made once.
   3. Page words and buttons fade out as they slide under the bar; photos do not. */

type RGB = [number, number, number];
const VEIL = 0.47; // --nav-veil
const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const unlin = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Contrast of white words on a ground of luminance `l`. */
const whiteRatio = (l: number) => 1.05 / (l + 0.05);
/** Contrast of black words on a ground of luminance `l`. */
const blackRatio = (l: number) => (l + 0.05) / 0.05;
/** The spots each ink fails, under `min`:1. */
function failCount(grounds: RGB[], min: number) {
  let w = 0,
    b = 0;
  for (const g of grounds) {
    const l = lum(g);
    if (whiteRatio(l) < min) w++;
    if (blackRatio(l) < min) b++;
  }
  return { w, b };
}
/** The bar's one ink: the one that leaves the fewest spots under 4.5:1 (WCAG AA) through the words, not the one
    most stretches prefer (audit 2026-11-22, P1). The other ink takes over only once it fails clearly fewer spots,
    so a busy photo does not flip the bar back and forth. */
export function barInk(grounds: RGB[], was: string | null): "w" | "b" {
  const { w, b } = failCount(grounds, 4.5);
  const lead = Math.max(1, grounds.length * 0.1); // clearly: a tenth of the spots
  if (was === "w") return w - b > lead ? "b" : "w";
  if (was === "b") return b - w > lead ? "w" : "b";
  return w <= b ? "w" : "b";
}
/** Spots the better ink still fails, at 4.5:1 or the given ratio. */
const fewest = (grounds: RGB[], min = 4.5) => {
  const { w, b } = failCount(grounds, min);
  return Math.min(w, b);
};

let shared: CanvasRenderingContext2D | null | undefined;
/** The one 2d context for colour reads, made on first use. */
const sharedPen = () =>
  shared === undefined ? (shared = document.createElement("canvas").getContext("2d", { willReadFrequently: true })) : shared;

/** Any CSS colour as rgb plus alpha, through a 1px canvas (the tokens are oklch). */
const colours = new Map<string, [RGB, number]>();
function colour(css: string): [RGB, number] {
  let c = colours.get(css);
  if (c) return c;
  c = [[0, 0, 0], 0];
  const pen = sharedPen();
  if (pen && css) {
    pen.canvas.width = pen.canvas.height = 1;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = "#0000";
    pen.fillStyle = css;
    pen.fillRect(0, 0, 1, 1);
    try {
      const d = pen.getImageData(0, 0, 1, 1).data;
      c = [[d[0], d[1], d[2]], d[3] / 255];
    } catch {
      return c; // not cached: the next call tries again
    }
  }
  colours.set(css, c);
  return c;
}

/** A photo or film frame, shrunk to N by N. `null`: its pixels cannot be read. */
const N = 128; // 24, then 48: a thin dark strip in a photo (a shadow the links sat on) blurred into the bright ground around it
const thumbs = new WeakMap<Element, { at: number; src: string; data: Uint8ClampedArray | null }>();
/* A canvas of its own each time: a photo from a host that does not allow reading taints the canvas it is drawn
   on for good, and on the shared one every later read threw (a preview serves its photos from the live host). */
function read(src: CanvasImageSource): Uint8ClampedArray | null {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const x = c.getContext("2d");
    if (!x) return null;
    x.imageSmoothingQuality = "high"; // an average of the pixels, not every nth one
    x.drawImage(src, 0, 0, N, N);
    return x.getImageData(0, 0, N, N).data.slice();
  } catch {
    return null;
  }
}
/** A resized address at 256 wide (the largest look is 128px); any other address as it is. */
export const smallSrc = (url: string) => url.replace(/(\/cdn-cgi\/image\/width=)\d+/, "$1256");
/** `?homefix`: a photo or film frame shrunk to w by h off the main thread, then read. Drawn whole on the page's thread, a
    1000 to 1600px photo cost 110 to 157ms a read at 2x CPU (its decode lands on the readback); the small bitmap reads in
    well under a millisecond. Resolves null when its pixels cannot be read. */
export async function bake(src: HTMLImageElement | HTMLVideoElement, w: number, h: number) {
  try {
    /* A photo goes in as its file (from the HTTP cache): a blob is decoded off the main thread, where Chromium decodes
       an <img> handed to createImageBitmap on the page's thread (measured: up to 254ms a call). A film hands over its frame.
       The resizer varies by Accept and fetch() sends its own, so the shown size never came from the cache: every wall
       photo came down twice (2.8 MB more on the home at 1440). A small copy is asked for instead. */
    const from = src instanceof HTMLImageElement ? await (await fetch(smallSrc(src.currentSrc || src.src))).blob() : src;
    const bm = await createImageBitmap(from, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    if (!x) {
      bm.close();
      return null;
    }
    x.imageSmoothingQuality = "high";
    x.drawImage(bm, 0, 0, w, h); // sized again, in case a browser ignored the resize
    bm.close();
    return x.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }
}
/** Photos and frames being shrunk by bake(), by element: their look waits for it. */
const baking = new WeakSet<Element>();
/* A photo from another host with no CORS mode cannot be read, and Safari logs an error for the try even when it is
   caught (QA: 10 to 12 a load on previews). So it is not tried: such a photo goes straight to its same-host copy. */
export const foreign = (src: string, el: HTMLImageElement | HTMLVideoElement) => {
  if (!src || /^(data|blob):/.test(src)) return false;
  try {
    return new URL(src, location.href).origin !== location.origin && el.crossOrigin === null;
  } catch {
    return true;
  }
};
/** Called when a photo that could not be read has a readable copy: the header looks again. */
let poke = () => {};
/** A same-host copy by photo address: null while it loads, false when it cannot be had. */
const copies = new Map<string, Uint8ClampedArray | null | false>();
/** True once a photo needed a same-host copy (a preview; the live site reads its own photos): the header then asks ahead. */
let copied = false;
/** A photo's small copy, and `pending`: the photo is there but its pixels are not known yet (still loading, or its copy is). */
type Thumb = { data: Uint8ClampedArray | null; pending: boolean };
function thumb(el: HTMLImageElement | HTMLVideoElement): Thumb {
  const film = el instanceof HTMLVideoElement,
    src = el.currentSrc || el.src,
    now = performance.now();
  const had = thumbs.get(el);
  if (had && had.src === src && (!film || now - had.at < 400))
    return { data: had.data ?? (copies.get(src) || null), pending: !had.data && copies.get(src) === null };
  // not all there yet: drawn now it would read as black, and that would be kept (the load event looks again)
  if (!film && !el.complete) return { data: null, pending: true };
  /* `?homefix`: shrunk off the main thread, kept per element (a film's for a second, it changes slowly under a word);
     the word keeps its ink until it lands. */
  if (homefix() && !foreign(src, el) && (film ? el.readyState >= 2 : el.naturalWidth)) {
    if (!baking.has(el)) {
      baking.add(el);
      bake(el, N, N).then((d) => {
        baking.delete(el);
        thumbs.set(el, { at: performance.now() + (film ? 600 : 0), src, data: d });
        poke();
      });
    }
    return { data: had?.data ?? null, pending: !had };
  }
  const data = foreign(src, el) ? null : read(el);
  thumbs.set(el, { at: now, src, data });
  if (data || film) return { data, pending: false };
  /* Unreadable: the same file from this host, without the resizer (`/cdn-cgi/image/<options>/<path>` on another
     host becomes `/<path>` here). Asked for once; the word keeps its ink until it lands. */
  const plainFile = plainSrc(src);
  if (plainFile && !copies.has(src)) {
    copied = true;
    copies.set(src, null);
    const im = new Image();
    // a provider still stays on its host, which answers CORS: asked for in that mode it can be read
    if (!plainFile.startsWith("/")) im.crossOrigin = "anonymous";
    im.src = plainFile;
    // decoded off the main thread first: the copy is the full-size original, and drawing it undecoded takes the
    // frame (200 to 300ms frames as new photos come under the bar)
    im.decode().then(
      () => (copies.set(src, read(im) ?? false), poke()),
      () => copies.set(src, false),
    );
  }
  return { data: copies.get(src) || null, pending: copies.get(src) === null };
}

/* Where a photo is painted. The v4 hero's columns sit 48 and 80px forward under `.mt-stage`'s perspective. Chromium
   and Firefox paint them in perspective and report the box that way. WebKit paints them flat: on Windows it reports
   the flat box too, on a Mac it reports the projected one, so a look would read a row of the photo 30px off the one
   under the word. Asking what is at a point does not help, on a Mac that follows
   the report. So in WebKit a box that comes back scaled by the perspective is put back: flat = O + (reported - O) / S,
   O the perspective origin. Kept for one look, as `seen` is. */
const boxes = new Map<Element, { left: number; top: number; width: number; height: number }>();
const webkit = () => navigator.vendor.startsWith("Apple");
/** The perspectives a box was put back from: each stage and the scales under it. Safari's answer to "what is at this
    point" follows the reported box too, so `under` also asks at the point each of these would report, or a
    photo whose painted bottom edge is 15px under the words is never found.
    shortcut: a scale is only known once a photo at that depth was looked at, which the top of the hero does. */
const stages = new Map<Element, Set<number>>();
function hits(x: number, y: number) {
  const list = document.elementsFromPoint(x, y);
  for (const [stage, scales] of stages) {
    if (!stage.isConnected) {
      stages.delete(stage);
      continue;
    }
    const sr = stage.getBoundingClientRect(),
      o = getComputedStyle(stage).perspectiveOrigin.split(" ").map(parseFloat);
    const ox = sr.left + o[0],
      oy = sr.top + o[1];
    // photos only, ahead of the rest: `pixel` drops the ones whose painted box does not hold the point
    for (const S of scales)
      list.unshift(
        ...document
          .elementsFromPoint(ox + (x - ox) * S, oy + (y - oy) * S)
          .filter((e) => e instanceof HTMLImageElement && !list.includes(e)),
      );
  }
  return list;
}
function box(el: HTMLElement) {
  const had = boxes.get(el);
  if (had) return had;
  const g = el.getBoundingClientRect();
  let r = { left: g.left, top: g.top, width: g.width, height: g.height };
  if (webkit() && el.offsetHeight) {
    let z = 0,
      persp = 0,
      stage: Element | null = null;
    for (let n: Element | null = el; n && n !== document.body && !persp; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (n !== el && cs.perspective !== "none") {
        persp = parseFloat(cs.perspective);
        stage = n;
      } else {
        const t = cs.translate.split(" ");
        if (t.length === 3) z += parseFloat(t[2]) || 0;
        const m = /^matrix3d\((.+)\)$/.exec(cs.transform);
        if (m) z += parseFloat(m[1].split(",")[14]) || 0;
      }
    }
    const S = stage && z && z < persp ? persp / (persp - z) : 1,
      k = g.height / el.offsetHeight;
    // reported in perspective: the box is S times its laid-out height, not 1
    if (stage && Math.abs(S - 1) > 0.005 && Math.abs(k - S) < Math.abs(k - 1)) {
      const sr = stage.getBoundingClientRect(),
        o = getComputedStyle(stage).perspectiveOrigin.split(" ").map(parseFloat);
      const ox = sr.left + o[0],
        oy = sr.top + o[1];
      (stages.get(stage) ?? stages.set(stage, new Set()).get(stage)!).add(S);
      r = { left: ox + (g.left - ox) / S, top: oy + (g.top - oy) / S, width: g.width / S, height: g.height / S };
    }
  }
  boxes.set(el, r);
  return r;
}

/** A look at a photo: its colour, or null, with `pending` while its pixels are on their way. */
type Sample = { rgb: RGB | null; pending: boolean };
const NONE: Sample = { rgb: null, pending: false },
  WAIT: Sample = { rgb: null, pending: true };

/** The mean, in light, of a small copy over the patch `hw` by `hh` either side of a point, for a picture painted
    at `left`, `top`, `w` by `h` on screen. */
function patchMean(
  data: Uint8ClampedArray,
  left: number,
  top: number,
  w: number,
  h: number,
  x: number,
  y: number,
  hw: number,
  hh: number,
): RGB {
  const cell = (t: number) => Math.min(N - 1, Math.max(0, Math.floor(t * N)));
  const i0 = cell((x - hw - left) / w),
    i1 = cell((x + hw - left) / w),
    j0 = cell((y - hh - top) / h),
    j1 = cell((y + hh - top) / h);
  // at most 8 by 8 cells of the patch
  const di = Math.max(1, Math.ceil((i1 - i0 + 1) / 8)),
    dj = Math.max(1, Math.ceil((j1 - j0 + 1) / 8));
  let R = 0,
    G = 0,
    B = 0,
    k = 0;
  for (let j = j0; j <= j1; j += dj)
    for (let i = i0; i <= i1; i += di) {
      const q = (j * N + i) * 4;
      R += lin(data[q]);
      G += lin(data[q + 1]);
      B += lin(data[q + 2]);
      k++;
    }
  return [unlin(R / k), unlin(G / k), unlin(B / k)];
}

/** The colour of a photo or film at a point on screen, through its object-fit and object-position: the mean, in
    light, of the patch `hw` by `hh` either side of the point (the stretch of a word it stands for). */
function pixel(el: HTMLImageElement | HTMLVideoElement, x: number, y: number, hw = 0, hh = 0): Sample {
  const nw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth,
    nh = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  if (!nw || !nh) return el instanceof HTMLImageElement && (el.currentSrc || el.src) ? WAIT : NONE; // an image that has not arrived
  const { data, pending } = thumb(el);
  if (!data) return pending ? WAIT : NONE;
  const r = box(el),
    cs = getComputedStyle(el);
  // the photo's own box on screen: the element's, or the fitted picture inside it
  let left = r.left,
    top = r.top,
    w = r.width,
    h = r.height;
  if (cs.objectFit === "cover" || cs.objectFit === "contain") {
    const s = cs.objectFit === "cover" ? Math.max(r.width / nw, r.height / nh) : Math.min(r.width / nw, r.height / nh);
    const [px, py] = cs.objectPosition.split(" ").map((p) => (p.endsWith("%") ? parseFloat(p) / 100 : 0.5));
    w = nw * s;
    h = nh * s;
    left = r.left + (r.width - w) * (px ?? 0.5);
    top = r.top + (r.height - h) * (py ?? 0.5);
  }
  const u = (x - left) / w,
    v = (y - top) / h;
  if (u < 0 || u > 1 || v < 0 || v > 1) return NONE;
  return { rgb: patchMean(data, left, top, w, h, x, y, hw, hh), pending: false };
}

/* The home intro fills the wall's edge columns with tiles of its own (`.mt-ix i`, intro/index.tsx): a CSS background
   photo each, in a layer the pointer passes through, so asking what is at a point never finds them. Under them the
   bar would see the page and put white words on a white photo. So a
   point is also looked up among those tiles by their boxes, and the tile's photo read as a photo is. */
const tileImgs = new Map<string, HTMLImageElement>();
function tileAt(layer: Element, x: number, y: number): HTMLElement | null {
  for (const t of layer.querySelectorAll<HTMLElement>(":scope > div > i")) {
    const r = box(t);
    if (x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height) return t;
  }
  return null;
}
/** A tile's photo at a point, `background-size: cover` at its centre; `pending` while it loads. */
function tilePixel(t: HTMLElement, x: number, y: number, hw = 0, hh = 0): Sample {
  const url = /url\(["']?([^"')]+)["']?\)/.exec(t.style.backgroundImage)?.[1];
  if (!url) return NONE;
  let im = tileImgs.get(url);
  if (!im) {
    im = new Image();
    im.src = url; // the intro loaded these already: from the cache
    im.decode().then(
      () => poke(),
      () => {},
    );
    tileImgs.set(url, im);
  }
  const nw = im.naturalWidth,
    nh = im.naturalHeight;
  if (!im.complete || !nw || !nh) return WAIT;
  const { data, pending } = thumb(im);
  if (!data) return pending ? WAIT : NONE;
  const r = box(t),
    sc = Math.max(r.width / nw, r.height / nh),
    w = nw * sc,
    h = nh * sc;
  const left = r.left + (r.width - w) / 2,
    top = r.top + (r.height - h) / 2;
  return { rgb: patchMean(data, left, top, w, h, x, y, hw, hh), pending: false };
}

/** `?navdbg`: what each look saw, for `window.__navink()` (a Mac reads words under 3:1 that pass on Windows). Null otherwise. */
let dbg: unknown[] | null = null;
/** Each photo's strength, kept for one look (cleared at the start of the next). */
const seen = new Map<Element, number>();
/** Filled by `under`: the same thing's colour at another height of the same column (`at`), or at another point of its
    box (`atXY`), null where it does not reach or its pixels are not in. */
type Hit = { at?: (y: number) => RGB | null; atXY?: (x: number, y: number) => RGB | null; unknown?: boolean };
/** One `?navdbg` record of what `under` found at a point: an intro tile, a photo or film, or a painted box. */
function trace(kind: "tile" | "img" | "box", el: Element, x: number, y: number, rgb: RGB | null, o = 0, pending = false) {
  if (!dbg) return;
  const at = { x: Math.round(x), y: Math.round(y) };
  const shade = rgb?.map(Math.round) ?? null;
  if (kind === "tile")
    dbg.push({ ...at, tile: (el as HTMLElement).style.backgroundImage.slice(-40, -2), o: +o.toFixed(2), rgb: shade, pending });
  else if (kind === "box") dbg.push({ ...at, box: (el.className?.toString() || el.tagName).slice(0, 40), rgb: shade });
  else {
    const src = (el as HTMLImageElement).currentSrc;
    const copy = copies.has(src) ? (copies.get(src) ? "in" : copies.get(src) === null ? "loading" : "failed") : "none";
    const fitted = Object.values(box(el as HTMLElement)).map(Math.round);
    const { left, top, width, height } = el.getBoundingClientRect();
    dbg.push({
      ...at,
      img: (el instanceof HTMLImageElement ? el.currentSrc || el.src : "video").slice(-48),
      complete: el instanceof HTMLImageElement ? el.complete : true,
      o: +o.toFixed(2),
      copy,
      rgb: shade,
      pending,
      box: fitted,
      rect: [left, top, width, height].map(Math.round),
    });
  }
}
/** How solid `el` shows: `base()` times its own opacity and every parent's up to the body. Kept in `seen` for one look. */
function opacityOf(el: Element, base = () => 1): number {
  let o = seen.get(el);
  if (o === undefined) {
    o = base();
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) o *= +getComputedStyle(n).opacity;
    seen.set(el, o);
  }
  return o;
}
/** What shows at a point, under the header: the first photo, film or painted box from the top. */
function under(x: number, y: number, hdr: HTMLElement, page: RGB, hit?: Hit, hw = 0, hh = 0): RGB {
  const list = hits(x, y);
  const layer = document.querySelector(".mt-ix");
  /* An intro tile or a photo read at this point by `read`, mixed over the page by its strength `o`, and `hit.at`
     reading the same thing at other heights of its box. Null while there is nothing to read; a pending read marks
     the hit unknown, since what is behind a photo still loading (its dark tile) is not the ground. */
  const sampled = (el: HTMLElement, o: number, read: (x: number, y: number) => Sample): RGB | null => {
    const { rgb: p, pending } = read(x, y);
    trace(el instanceof HTMLImageElement || el instanceof HTMLVideoElement ? "img" : "tile", el, x, y, p, o, pending);
    if (p) {
      const s = o,
        mix = (q: RGB) => (s > 0.97 ? q : (q.map((v, i) => v * s + page[i] * (1 - s)) as RGB));
      if (hit) {
        const r = box(el);
        hit.at = (yy) => {
          const q = yy < r.top || yy > r.top + r.height ? null : read(x, yy).rgb;
          return q && mix(q);
        };
        hit.atXY = (xx, yy) => {
          const q = xx < r.left || xx > r.left + r.width || yy < r.top || yy > r.top + r.height ? null : read(xx, yy).rgb;
          return q && mix(q);
        };
      }
      return mix(p);
    }
    if (pending && hit) hit.unknown = true;
    return null;
  };
  for (const el of list) {
    if (hdr.contains(el)) continue;
    // past every photo at the point and down to what holds the intro's tiles: one of those may be painted here
    if (layer && el.contains(layer)) {
      const t = tileAt(layer, x, y);
      if (t) {
        // its column's veil (the `b` over the strip, lifted as the intro lands) and the layers above, as for a photo
        const o = opacityOf(t, () => {
          const veil = t.parentElement?.querySelector(":scope > b");
          return 1 - (veil ? +getComputedStyle(veil).opacity : 0);
        });
        const c = o >= 0.08 ? sampled(t, o, (xx, yy) => tilePixel(t, xx, yy, hw, hh)) : null;
        if (c) return c;
      }
    }
    /* A photo's own frame (the .ph tile behind a portfolio or /book image) can come first in the list, through a
       pseudo-element of its own, though its photo is drawn over it: its dark tile is not the ground there
       (/book's bright hero would read as near black and the frost would never come up).
       Only while that photo's pixels can be read: until then the tile is what shows, and the safer guess. */
    if (
      !(el instanceof HTMLImageElement || el instanceof HTMLVideoElement) &&
      list.some(
        (o) =>
          o !== el &&
          el.contains(o) &&
          (o instanceof HTMLImageElement || o instanceof HTMLVideoElement) &&
          getComputedStyle(o).visibility !== "hidden" &&
          pixel(o, x, y, hw, hh).rgb,
      )
    )
      continue;
    if (el instanceof HTMLImageElement || el instanceof HTMLVideoElement) {
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden") continue;
      // how solid it is, through its parents: the v4 hero's wall thins out as it leaves (the hero stage, ten
      // levels up, is what dims), and a dark photo at half strength over a light page is a mid grey, not a dark ground
      const o = opacityOf(el);
      if (o < 0.08) continue;
      const c = sampled(el, o, (xx, yy) => pixel(el, xx, yy, hw, hh));
      if (c) return c;
      continue;
    }
    const [c, a] = colour(getComputedStyle(el).backgroundColor);
    if (a > 0.5) {
      trace("box", el, x, y, c);
      if (hit) {
        const r = el.getBoundingClientRect();
        hit.at = (yy) => (yy < r.top || yy > r.bottom ? null : c);
        hit.atXY = (xx, yy) => (xx < r.left || xx > r.right || yy < r.top || yy > r.bottom ? null : c);
      }
      return c;
    }
  }
  return page;
}

const WORDS = ".site-wm,.links a,.tbtn,.menu-btn,.hslot";

/** One header's ink and frost, between paints. */
type Bar = {
  /** How long the last look took, in ms: a slow device spaces its looks out while scrolling (`ask`, `tail`). */
  cost: number;
  bar: HTMLElement;
  root: HTMLElement;
  path: string;
  raf: number;
  timer: number;
  /** When the last paint ran. */
  last: number;
  frostT: number;
  /** When the ink last changed. */
  inkAt: number;
  lastY: number;
  /** The last scroll went down. */
  down: boolean;
};

/** The word's box as judged: an icon button by its icon, not its 32px box, half of which can be on a photo the icon is clear of. */
const wordBox = (el: HTMLElement) => ((el.matches(".tbtn,.menu-btn") && el.querySelector("svg")) || el).getBoundingClientRect();
/** A ground seen through the bar's veil. */
const veil = (g: RGB, page: RGB) => [0, 1, 2].map((i) => g[i] * (1 - VEIL) + page[i] * VEIL) as RGB;

/** The bar has no ground: the homepage while its hero shows (the v4 hero, or the cover), elsewhere the very top. */
function atTop(b: Bar) {
  const hero = b.path === "/" ? document.querySelector(".mt-hero, .a-cover") : null;
  // `data-mt-pasthero` is the v4 hero's own "the hero is over" (hero.ts, where it is set); the measure covers a build without it.
  return hero ? hero.getBoundingClientRect().bottom > b.bar.offsetHeight && !b.root.hasAttribute("data-mt-pasthero") : scrollY <= 8;
}

/* The v4 home: the bar's wordmark waits until the hero's big name has gone, faded by hero.ts
   or scrolled under the bar, so the name never shows twice. navfx.css hides it until this is set.
   Only once the name is fully gone, so the two never show together: faded out, hidden by hero.ts at the end
   of its exit, or wholly out of the window:
   on phones it scrolls up through the bar, and the wordmark must not come on while it is still passing under it.
   The whole block, tagline and buttons too, and 80px clear of the top: on an iPhone a ghost of the name can
   still show behind the status bar, with Inquire rising through it. */
function markNameGone(b: Bar) {
  const nm = b.path === "/" ? document.querySelector<HTMLElement>(".mt-name h1") : null;
  const nr = nm?.getBoundingClientRect();
  const blk = nm?.closest<HTMLElement>("[data-mt-name]");
  const br = blk?.getBoundingClientRect() ?? nr;
  // a phone's masthead (mtscroll.css) scrolls in the flow: hero.ts marks the name out once it has passed under the bar, and the buttons below it don't hold the wordmark back
  const phone = innerWidth < 600 && !!blk;
  const shows = phone
    ? !document.documentElement.hasAttribute("data-mt-nameout")
    : !!br && br.bottom > -80 && br.top < innerHeight && blk?.style.visibility !== "hidden" && parseFloat(blk?.style.opacity || "1") > 0.02;
  b.root.toggleAttribute("data-navnamegone", !shows);
}

/* A section that is dark in both themes (the v4 footer sets its own --bg) under a light page: the bar takes
   the dark ground there (navfx.css), or its light veil over it would be a mid grey nothing reads on. */
function markDark(b: Bar) {
  const [rootBg] = colour(getComputedStyle(b.root).getPropertyValue("--bg").trim());
  const sec = document.elementsFromPoint(innerWidth / 2, b.bar.getBoundingClientRect().bottom - 1).find((el) => !b.bar.contains(el));
  const [secBg] = sec ? colour(getComputedStyle(sec).getPropertyValue("--bg").trim()) : [rootBg];
  b.root.toggleAttribute("data-navdark", lum(rootBg) > 0.2 && lum(secBg) < 0.2);
}

/** What the words stand on: each stretch's ink as `data-inks`, the vote, and the grounds through the veil and without it. */
type Looks = { w: number; n: number; els: HTMLElement[]; grounds: RGB[]; raw: RGB[]; unseen: boolean; own: Map<HTMLElement, RGB[]> };

/* One ink for the whole bar: no word on its own, all of them fade to the other colour together.
   Each word still looks under itself in stretches; the stretches vote. */
function lookUnder(b: Bar, page: RGB, isTop: boolean, veiled: boolean): Looks {
  const out: Looks = { w: 0, n: 0, els: [], grounds: [], raw: [], unseen: false, own: new Map() };
  for (const el of b.bar.querySelectorAll<HTMLElement>(WORDS)) {
    const r = wordBox(el);
    if (!r.width || r.bottom < 0) continue;
    // a word that is not showing has no say (the v4 home hides the wordmark while the hero's name shows)
    if (+getComputedStyle(el).opacity < 0.1) continue;
    const mine: RGB[] = [];
    out.own.set(el, mine);
    /* One ink per stretch of about 16px, so a word that sits half on a photo and half on the page is white
       on one and black on the other (QA: "Ju" white on light grey). And one for the upper half and one for the
       lower: a photo's top or bottom edge can run through a word, and one look along the middle line would
       call the whole word. A stretch keeps its
       ink unless the other is clearly better, so it does not flicker on a busy photo, but never below 3:1.
       `data-inks` is the upper row, a slash, the lower row. */
    const n = Math.max(1, Math.round(r.width / 16));
    const ya = r.top + r.height * 0.25,
      yb = r.top + r.height * 0.75; // the middle of each half
    const prev = el.dataset.inks ?? "";
    const [pa = "", pb = ""] = prev.split("/");
    dbg?.push({ word: el.textContent?.trim().slice(0, 12) || el.className, prev, isTop, veiled });
    const pick = (g: RGB, was: string, unknown?: boolean) => {
      if (unknown) out.unseen = true;
      if (unknown && was) return was; // the photo's pixels are not in yet: keep the ink until they are
      const c = veiled ? veil(g, page) : g;
      if (!unknown) {
        out.grounds.push(c);
        out.raw.push(g);
        mine.push(c);
      }
      const l = lum(c),
        white = whiteRatio(l),
        black = blackRatio(l);
      return was === "w" && white >= 3 && white * 1.25 >= black
        ? "w"
        : was === "b" && black >= 3 && black * 1.25 >= white
          ? "b"
          : white >= black
            ? "w"
            : "b";
    };
    let ra = "",
      rb = "";
    /* The next stretch is usually on the same photo or box as the last one: read there with no new hit test. Each
       hit test walks every tile of the portfolio grid; a look asked about 130 of them and took 250ms at 2x CPU,
       ten times a second while scrolling (perf survey, 2026-12-20). */
    let up: Hit = {},
      down: Hit = {};
    for (let k = 0; k < n; k++) {
      const x = r.left + (r.width * (k + 0.5)) / n,
        hit: Hit = {},
        low: Hit = {};
      const hw = r.width / n / 2,
        hh = r.height / 4; // the patch each look stands for: one stretch, half the height
      const again = up.atXY?.(x, ya);
      let ca: RGB;
      if (again) {
        ca = again;
        hit.at = (yy) => up.atXY!(x, yy);
      } else {
        ca = under(x, ya, b.bar, page, hit, hw, hh);
        up = hit;
      }
      // the lower half is usually on the same photo or box: a second look only where that one ends
      let cb = hit.at?.(yb) ?? down.atXY?.(x, yb);
      if (!cb) {
        cb = under(x, yb, b.bar, page, low, hw, hh);
        down = low;
      }
      ra += pick(ca, pa.length === n ? pa[k] : "", hit.unknown);
      rb += pick(cb, pb.length === n ? pb[k] : "", hit.at ? false : low.unknown || hit.unknown);
    }
    const inks = ra + "/" + rb;
    el.dataset.inks = inks;
    out.w += inks.split("w").length - 1;
    out.n += 2 * n;
    out.els.push(el);
  }
  return out;
}

/* Pre-roll: while scrolling down, also look a little below the bar, at what is about to come under the words, so
   the frost is in before a word sits on the wrong photo (otherwise the menu sits on a dark figure for 0.3s before the fade).
   Only on the way down, so a page at rest at its top keeps no frost. */
function lookAhead(b: Bar, els: HTMLElement[], page: RGB, isTop: boolean) {
  const ahead: RGB[] = [];
  const bb = b.bar.getBoundingClientRect().bottom;
  for (const el of els) {
    const r = wordBox(el);
    // along one line the same photo or box is read again with no new hit test, as in `lookUnder`
    for (const dy of [28, 64]) {
      let last: Hit = {};
      for (const t of [0.15, 0.5, 0.85]) {
        const x = r.left + r.width * t,
          hit: Hit = {};
        let g = last.atXY?.(x, bb + dy);
        if (!g) {
          g = under(x, bb + dy, b.bar, page, hit);
          last = hit;
        }
        ahead.push(isTop ? g : veil(g, page));
      }
    }
  }
  return ahead;
}

/* The ground comes up over the hero while the bar's ink fails anywhere without it, and goes once it would not.
   On at once for any spot that fails, and then it stays for the rest of the hero: switched as each look found it,
   it would flash on and off across the masonry. It goes only back near the top of the page,
   after 1.2s with nothing failing, faded (navfx.css). */
function setFrost(b: Bar, fails: number, isTop: boolean) {
  const { bar } = b;
  if (!isTop) {
    // past the top: comes up where a word fails through the usual ground, and once up it stays, ink fixed
    clearTimeout(b.frostT);
    b.frostT = 0;
    if (fails || bar.getAttribute("data-navfrost") === "off") bar.setAttribute("data-navfrost", "");
  } else if (fails) {
    clearTimeout(b.frostT);
    b.frostT = 0;
    if (bar.getAttribute("data-navfrost") !== "") bar.setAttribute("data-navfrost", "");
  } else if (bar.getAttribute("data-navfrost") === "" && !b.frostT && scrollY < innerHeight / 4)
    b.frostT = window.setTimeout(() => {
      bar.setAttribute("data-navfrost", "off");
      b.frostT = window.setTimeout(() => {
        b.frostT = 0;
        if (bar.getAttribute("data-navfrost") === "off") bar.removeAttribute("data-navfrost");
      }, 300);
    }, 1200);
}

/** Every word takes the bar's ink; `data-cr` is each word's worst contrast as drawn, for QA. */
function inkWords(els: HTMLElement[], own: Map<HTMLElement, RGB[]>, ink: string) {
  for (const el of els) {
    const g = own.get(el) ?? [];
    el.dataset.cr = g.length ? Math.min(...g.map((c) => (ink === "w" ? whiteRatio(lum(c)) : blackRatio(lum(c))))).toFixed(1) : "";
    if (el.dataset.ink === ink) continue;
    el.dataset.ink = ink;
    el.style.setProperty("--nav-ink", ink === "w" ? "#fff" : "#000"); // navfx.css fades the colour
  }
}

/** One look at the bar: whether it has a ground, the name, the dark section, the ink, and the frost. */
function paint(b: Bar) {
  const { bar, root } = b;
  b.raf = 0;
  b.last = performance.now();
  seen.clear();
  boxes.clear();
  const isTop = atTop(b);
  root.toggleAttribute("data-navtop", isTop);
  markNameGone(b);
  markDark(b);
  const [page] = colour(getComputedStyle(bar).getPropertyValue("--bg").trim());
  /* Over the home hero the bar has no ground, and no one ink reads on every photo: the ground comes up there
     while a word would fall under 4.5:1 without it (Julian picked "frost" from the prototype). */
  /* The frost stays on past the hero once it is up (a "carry"): dropping it where the hero ends would bring the
     bar's own ground back in from transparent and hand the ink back to the photos, flipping white, black, white with
     the wordmark and menu apart. It goes only near the top of the page (setFrost). */
  const frosted = bar.getAttribute("data-navfrost") === ""; // "off" is the frost fading out
  /* Safari's bounce past the top runs scrollY below 0 and back (-4, -3, -2, -1, 0): read as is, the last step is
     "down", so a page at rest at its top would keep looking ahead and fade the frost in and out every 1.25s. Overscroll
     is no direction: counted from 0. */
  const sy = Math.max(0, scrollY);
  if (sy !== b.lastY) {
    b.down = sy > b.lastY;
    b.lastY = sy;
  }
  const veiled = (!isTop && !root.hasAttribute("data-tuck")) || frosted;
  const looks = lookUnder(b, page, isTop, veiled);
  if (!looks.n) return;
  // the one ink that fails the fewest spots (`barInk`); while every photo under the bar is loading, the stretches vote (60% to flip)
  const was = bar.getAttribute("data-ink"),
    share = looks.w / looks.n;
  const voted = was === "w" ? (share >= 0.4 ? "w" : "b") : was === "b" ? (share <= 0.6 ? "b" : "w") : share >= 0.5 ? "w" : "b";
  /* Under the frost the theme's ink, fixed and never sampled: the frost is a 62% veil of the page colour, so black
     on it (light) or white on it (dark) holds at least 6:1 over any photo, and both words always share it.
     Elsewhere the ink that fails fewest; held 300ms, so it does not flip for a few frames on a busy photo. */
  /* ds: over a section that is dark in both themes (the footer photo on a light page) the bar's ground is dark
     (`data-navdark`), so its fixed ink is the light one: it stayed black there, at 1.0 to 1.6:1. */
  const themeInk = root.dataset.theme === "light" && !(dsOn() && root.hasAttribute("data-navdark")) ? "b" : "w";
  const pick = frosted ? themeInk : looks.grounds.length ? barInk(looks.grounds, was) : voted;
  const now = performance.now();
  let ink = was && pick !== was && !frosted && now - b.inkAt < 300 ? was : pick;
  if (ink !== was) b.inkAt = now;
  bar.setAttribute("data-ink", ink);
  // at 6:1, a margin over 4.5, so it is up before a word actually fails
  const ahead = b.down && !frosted && (isTop || veiled) ? lookAhead(b, looks.els, page, isTop) : [];
  /* Every page, not only the home hero: words fall under 4.5:1 through the bar's usual 47% ground over a bright
     photo. Past the
     top, the bar already has that ground, so a word is judged through it: where it would still fall under 6:1, the
     frost comes up there too and the ink becomes the theme's. A plain page ground never fails, so it never shows there.
     Past the top the bar's blur (24px) and saturate (1.8) pull light in from around each point, so the ground as drawn
     can sit well above the one a look samples: judged there at 7.5:1, not 6 (words at 4.0 just
     past the top of a project page, and /book's current link at 3.7). The look ahead reaches 64px below the bar.
     Past the top, a photo under a word whose pixels are still on their way counts as failing: the first time one slides
     under the bar its small copy takes a few frames, and the frost waited for it (four words at
     4.0 to 4.1 for about 0.2s at the hero edge of a project page). The frost latches, so this only brings it up
     sooner; a plain page has no photo, so it never fires there. */
  const { grounds, raw, unseen } = looks;
  const fails = isTop
    ? raw.length
      ? fewest(raw.concat(ahead), 6)
      : 0
    : veiled && !frosted && (grounds.length || unseen)
      ? (unseen ? 1 : 0) || fewest(grounds.concat(ahead), 7.5)
      : 0;
  setFrost(b, fails, isTop);
  /* The paint that brings the frost up takes the theme's ink at once: the ink above was picked before the frost
     was decided, so for one frame it was the photos' (black over the dark hero, then white). */
  if (!frosted && bar.getAttribute("data-navfrost") === "" && ink !== themeInk) {
    ink = themeInk;
    b.inkAt = now;
    bar.setAttribute("data-ink", ink);
  }
  inkWords(looks.els, looks.own, ink);
}

/* Words and buttons under the bar. An observer on the band at the top of the window names the few that are in
   it; only those are measured, and each gets a mask cut along a line just under the bar. It follows anything
   that moves, by scroll or by transform (the v4 hero), and nothing outside the band carries a mask. */
/** A modal dialog is drawn over the header, never under it: its words take no cut. The large view's count and
    Close sit in the band under the bar and were masked away in Chrome and Safari. */
export const underBar = (el: Element) => !el.closest("dialog, .wlens");
const EDGE = 20,
  SOFT = 28; // the line sits this far under the bar; the fade is this deep above it
function underBarMasks(bar: HTMLElement) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const live = new Set<HTMLElement>(),
    watched = new WeakSet<Element>(),
    cuts = new WeakMap<HTMLElement, string>();
  let cutRaf = 0,
    still = 0,
    count = -1;
  const mask = (el: HTMLElement, m: string) => {
    if ((cuts.get(el) ?? "") === m) return false;
    cuts.set(el, m);
    el.style.setProperty("-webkit-mask-image", m);
    el.style.maskImage = m;
    return true;
  };
  const cut = () => {
    cutRaf = 0;
    const bottom = bar.getBoundingClientRect().bottom,
      line = bottom > 0 ? Math.round(bottom) + EDGE : 0; // the bar can slide away
    let moved = false;
    for (const el of live) {
      const t = Math.round(el.getBoundingClientRect().top);
      if (mask(el, line && t < line ? `linear-gradient(#0000 ${line - t - SOFT}px,#000 ${line - t}px)` : "")) moved = true;
    }
    still = moved ? 0 : still + 1;
    // keeps going while things still move with no scroll event (a glide after the wheel stops), then rests
    // reduced motion: no glide to follow after the wheel stops, so it rests on the first still frame
    if (live.size && still < (calm.matches ? 1 : 30)) cutRaf = requestAnimationFrame(cut);
  };
  const kick = () => {
    still = 0;
    if (live.size && !cutRaf) cutRaf = requestAnimationFrame(cut);
  };
  // one look without restarting the count: the loop runs on only if a mask changed (kick from the 500ms tick kept it at 60fps forever, audit 2026-12-12)
  /* Same scroll, page height and bar edge as the last peek: nothing under the bar moved, so no look (a phone at rest spent 2 rAF a second
     here, idle audit 2026-12-14). A glide, reflow or bar slide changes one of them. */
  let peekAt = "";
  const peek = () => {
    const at = `${scrollY},${document.documentElement.scrollHeight},${innerWidth},${Math.round(bar.getBoundingClientRect().bottom)}`;
    if (at === peekAt) return;
    peekAt = at;
    if (live.size && !cutRaf) cutRaf = requestAnimationFrame(cut);
  };
  const band = () =>
    new IntersectionObserver(
      (es) => {
        for (const e of es) {
          const el = e.target as HTMLElement;
          // one that already wears a mask of its own (the client marks) keeps it
          if (e.isIntersecting) {
            if (getComputedStyle(el).maskImage === "none") live.add(el);
          } else if (live.delete(el)) mask(el, "");
        }
        kick();
      },
      { rootMargin: `0px 0px -${Math.max(0, innerHeight - bar.offsetHeight - EDGE - 8)}px 0px` },
    );
  let io = band();
  // every element that holds text of its own, and every control: never one that only wraps a photo
  const scan = () => {
    const main = document.getElementById("main");
    if (!main) return;
    const n = main.getElementsByTagName("*").length;
    if (n === count) return;
    count = n;
    const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const el = t.parentElement;
      if (el && !watched.has(el) && t.nodeValue?.trim() && underBar(el)) {
        watched.add(el);
        io.observe(el);
      }
    }
    for (const el of main.querySelectorAll("button,input,select,textarea"))
      if (!watched.has(el) && underBar(el)) {
        watched.add(el);
        io.observe(el);
      }
  };
  const rebind = () => {
    io.disconnect();
    for (const el of live) mask(el, "");
    live.clear();
    io = band();
    count = -1;
    const main = document.getElementById("main");
    // the old observer's elements go to the new one
    if (main) for (const el of main.querySelectorAll<HTMLElement>("*")) watched.delete(el);
    scan();
  };
  const stop = () => {
    io.disconnect();
    cancelAnimationFrame(cutRaf);
    for (const el of live) mask(el, "");
  };
  scan();
  return { kick, peek, scan, rebind, stop };
}

/* On a preview, where photos need a same-host copy: ask for the ones near the window before they reach the bar. */
function copyAhead() {
  if (!copied) return;
  for (const im of document.querySelectorAll<HTMLImageElement>("#main img")) {
    const q = im.getBoundingClientRect();
    if (q.width && q.bottom > -innerHeight / 2 && q.top < innerHeight * 2) thumb(im);
  }
}

export function useNavInk(hdr: React.RefObject<HTMLElement | null>, path: string) {
  React.useEffect(() => {
    const bar = hdr.current,
      root = document.documentElement;
    if (!bar) return;
    const b: Bar = { cost: 0, bar, root, path, raf: 0, timer: 0, last: 0, frostT: 0, inkAt: 0, lastY: Math.max(0, scrollY), down: false };
    const look = () => {
      const t = performance.now();
      paint(b);
      b.cost = performance.now() - t;
    };
    /* While scrolling, looks take at most about an eighth of the main thread: where one costs 100ms (a throttled
       laptop on the portfolio grid) they come 800ms apart, not 100. A fast machine keeps its cadence. The tail still
       runs 1.1s past the last scroll, so the last look lands where the page stopped. */
    const spaced = () => performance.now() - b.last > b.cost * 8;
    if (/[?&]navdbg/.test(location.search))
      (window as unknown as { __navink: () => unknown[] }).__navink = () => ((dbg = []), look(), [dbg, (dbg = null)][0] as unknown[]);
    const masks = underBarMasks(bar);

    /* At most every 50ms while scrolling. The v4 hero's wall glides on for about a second after the last scroll
       event, so it keeps looking through that second too: one look at 120ms left the ink a photo behind (QA). */
    let until = 0;
    /* `data-navtop` is any page's top (scrollY <= 8): only the home's hero has moving photos, so only it is looked at
       every frame. Read as any top, every page sat at the top looking 60 times a second (audit 2026-12-02). */
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    // reduced motion: the wall neither glides nor tilts, so the hero gets the same looks as any page
    const playing = () => [...document.querySelectorAll("video")].some((v) => !v.paused);
    const overHero = () => path === "/" && !calm.matches && root.hasAttribute("data-navtop");
    const lite = inkLite();
    // near the top with the frost up, keep looking: only a look there starts its fade (a jump to the top left it on, QA)
    const frostNearTop = () => bar.getAttribute("data-navfrost") === "" && scrollY < innerHeight / 4;
    const tail = () => {
      if (!(lite && !overHero() && Math.max(0, scrollY) === b.lastY && !playing() && !frostNearTop()) && (overHero() || spaced()))
        b.raf ||= requestAnimationFrame(look);
      // over the homepage hero the words sit on moving photos with no ground: every frame there, 60ms elsewhere
      if (performance.now() < until) b.timer = window.setTimeout(tail, overHero() ? 16 : homefix() ? 100 : 60);
    };
    const ask = () => {
      until = performance.now() + 1100;
      clearTimeout(b.timer);
      b.timer = window.setTimeout(tail, 60);
      if (!b.raf && performance.now() - b.last > (overHero() ? 12 : homefix() ? 100 : 50) && (overHero() || spaced())) b.raf = requestAnimationFrame(look);
    };
    poke = ask;
    // the wall tilts with the mouse (motion/depth.ts): look while it moves, rest 1.1s after it stops
    const tilt = (e: PointerEvent) => e.pointerType === "mouse" && overHero() && ask();
    // over the hero a photo landing is the idle wall's swap: one look, not the 16ms tail (that was half the idle cost)
    let again2 = 0;
    const loaded = (e: Event) => {
      const t = e.target;
      if (!(t instanceof HTMLImageElement || t instanceof HTMLVideoElement)) return;
      if (lite) {
        // only what reaches the bar and the 64px it looks ahead; a photo at rest needs one look
        const r = t.getBoundingClientRect();
        if (r.bottom > 0 && r.top < bar.getBoundingClientRect().bottom + 64) {
          b.raf ||= requestAnimationFrame(look);
          // and once more, once its small copy is made
          clearTimeout(again2);
          again2 = window.setTimeout(() => (b.raf ||= requestAnimationFrame(look)), 400);
        }
        return;
      }
      if (overHero()) b.raf ||= requestAnimationFrame(look);
      else ask();
    };
    addEventListener("scroll", ask, { passive: true });
    addEventListener("scroll", masks.kick, { passive: true });
    addEventListener("resize", ask);
    addEventListener("resize", masks.rebind);
    addEventListener("pointermove", tilt, { passive: true });
    document.addEventListener("load", loaded, true);
    document.addEventListener("loadeddata", loaded, true);
    const watch = new MutationObserver(ask);
    watch.observe(root, { attributeFilter: ["data-theme", "data-tuck", "data-mt-intro", "data-mt-pasthero"] });
    look();
    /* Photos also move with no scroll event (the v4 hero glides on after the wheel stops, films play): look again twice a second.
       One look, not ask(): ask() pushes the 1.1s tail past the next tick, so the 60ms looks never stopped (audit 2026-12-02:
       /portfolio 68 to 84% busy at rest). The home hero too: ask() here kept its 16ms tail running forever, 26% busy idle
       (audit 2026-12-12). Scroll and the mouse tilt start that tail; an idle photo swap is caught by this look. */
    const once = () => {
      // `?homefix`: same scroll as the last look and no film playing, so the same things sit under the bar
      if (homefix() && Math.max(0, scrollY) === b.lastY && !playing() && !frostNearTop()) return;
      b.raf ||= requestAnimationFrame(look);
    };
    const again = window.setInterval(() => document.hidden || (once(), masks.scan(), masks.peek(), copyAhead()), 500);
    const unprime = primeGpu(bar.offsetHeight);
    return () => {
      unprime();
      removeEventListener("scroll", ask);
      removeEventListener("scroll", masks.kick);
      removeEventListener("resize", ask);
      removeEventListener("resize", masks.rebind);
      removeEventListener("pointermove", tilt);
      masks.stop();
      document.removeEventListener("load", loaded, true);
      document.removeEventListener("loadeddata", loaded, true);
      watch.disconnect();
      clearTimeout(b.timer);
      clearTimeout(b.frostT);
      bar.removeAttribute("data-navfrost");
      clearInterval(again);
      clearTimeout(again2);
      poke = () => {};
      cancelAnimationFrame(b.raf);
      root.removeAttribute("data-navtop");
      root.removeAttribute("data-navdark");
      root.removeAttribute("data-navnamegone");
    };
  }, [hdr, path]);
}

/* For words that sit on the page with no ground of their own (Cover art's sound line,
   components/cover/cover-sound.tsx): the same measure as the bar's, one ink for the whole word. */

/** The page colour for `inkWord`, from any CSS colour. */
export const inkGround = (css: string): RGB => colour(css)[0];

/** White or black for one word, whichever reads better over what shows under it: `data-ink` ("w" / "b") and
    `--nav-ink` are set on it. `skip` is what holds the word, `page` what shows where nothing is painted.
    Never throws: a look that fails leaves the word the ink it had. */
export function inkWord(el: HTMLElement, skip: HTMLElement, page: RGB) {
  try {
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom < 0) return;
    seen.clear();
    // Five points along the word, and the middle one by brightness, so a few pixels over a gutter do not decide it.
    const ls = [0.1, 0.3, 0.5, 0.7, 0.9]
      .map((t) => lum(under(r.left + r.width * t, r.top + r.height / 2, skip, page)))
      .sort((a, b) => a - b);
    const white = whiteRatio(ls[2]),
      black = blackRatio(ls[2]);
    const was = el.dataset.ink;
    // Keep the ink it has unless the other one is clearly better, so a word does not flicker on a busy photo.
    const ink = was === "w" && white * 1.25 >= black ? "w" : was === "b" && black * 1.25 >= white ? "b" : white >= black ? "w" : "b";
    if (ink !== was) {
      el.dataset.ink = ink;
      el.style.setProperty("--nav-ink", ink === "w" ? "#fff" : "#000");
    }
  } catch {}
}
