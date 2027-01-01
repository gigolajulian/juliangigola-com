/** The lens edges (Julian, 2027-01-01, from the mock "Lens edges: where it goes"): at the left and right edge of a row or of the
    photo viewer the picture bends, smears sideways and splits into red and blue, feathered in from nothing.
    The page keeps its own pictures. Each side is drawn on a canvas over the row: first the tiles there, then the smear of them.
    Loaded when a row comes near the screen or the viewer opens (components/effects/edges.tsx), never with the page. */

import { corners, laidOut, link, type Box } from "./lens-gl";

const TILE_VERT = `#version 300 es
in vec2 a;
uniform vec4 rect; // in clip space: left, top, width, height
out vec2 uv;
void main() {
  uv = (a + 1.) * .5;
  gl_Position = vec4(rect.x + uv.x * rect.z, rect.y - uv.y * rect.w, 0, 1);
}`;
const TILE = `#version 300 es
precision highp float;
uniform sampler2D tile;
in vec2 uv;
out vec4 result;
void main() {
  if (uv.x > 1. || uv.y > 1.) discard; // the triangle reaches past the tile
  result = texture(tile, uv);
}`;
const SMEAR = `#version 300 es
precision highp float;
uniform sampler2D tiles;
uniform vec2 size;    // the canvas, CSS px
uniform vec2 strip;   // what the texture holds: its left, its width
uniform float side, dpr, zone, over, bend, blur, apart, fade;
out vec4 result;
void main() {
  vec2 p = gl_FragCoord.xy / dpr;
  float in2 = (side < 0. ? p.x : size.x - p.x) - over;
  // no line where it starts: a third of the way in it is still under a twentieth
  float v = clamp(1. - in2 / zone, 0., 1.);
  v *= v * v;
  float jitter = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5;
  vec3 color = vec3(0), sum = vec3(0);
  float cover = 0.;
  for (int i = 0; i < 28; i++) {
    float s = (float(i) + .5 + jitter) / 28.;
    // red at its inner end and blue at its outer end; together when apart is 0
    vec3 w = (vec3(s) - mix(vec3(.5), vec3(.22, .5, .78), apart)) / mix(.3, .2, apart);
    w = exp(-w * w);
    float x = p.x - side * v * bend + side * (s - .5) * v * blur;
    vec4 k = texture(tiles, vec2((x - strip.x) / strip.y, p.y / size.y));
    color += w * k.rgb; cover += w.g * k.a; sum += w;
  }
  // It crosses over to the page's own picture where nothing is bent yet: over 12px where the marks drift under it, and in a pixel
  // where it goes along with the row, so no letter is seen twice.
  result = vec4(color / sum, cover / sum.g) * clamp((zone - in2) / (over > 0. ? 1. : 12.), 0., 1.);
  if (fade > 0.) result *= smoothstep(0., fade, in2);
}`;

export type Tile = Box & { key: string };
/** `fade`: the outer px that also go to nothing, for a row that ends short of the screen. `over`: px the canvas has past each side. */
type Look = { zone: number; bend: number; blur: number; apart: boolean; fade?: number; over?: number };
type Rgb = [number, number, number];

export const dprFor = (w: number) => Math.min(w < 700 ? 3 : 2, devicePixelRatio || 1);

/** The two sides on this canvas. Null without WebGL2. */
export function createEdges(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true });
  if (!gl) return null;
  const tile = link(gl, TILE, TILE_VERT);
  const smear = link(gl, SMEAR);
  if (!tile || !smear) return null;
  corners(gl);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const rect = gl.getUniformLocation(tile, "rect");
  const u = Object.fromEntries(
    ["size", "strip", "side", "dpr", "zone", "over", "bend", "blur", "apart", "fade"].map((n) => [n, gl.getUniformLocation(smear, n)]),
  );
  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const held = new Map<string, WebGLTexture>();
  const room = texture();
  const buffer = gl.createFramebuffer();
  let roomSize = "";

  return {
    has: (key: string) => held.has(key),
    /** Hands the browser its context back: it keeps about sixteen, and drops the oldest. */
    free: () => void gl.getExtension("WEBGL_lose_context")?.loseContext(),
    /** Throws for a picture the browser will not hand over. */
    put(key: string, picture: TexImageSource) {
      const t = held.get(key) ?? texture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      held.set(key, t);
    },
    keep(keys: Set<string>) {
      for (const [key, t] of held)
        if (!keys.has(key)) {
          gl.deleteTexture(t);
          held.delete(key);
        }
    },
    /** `w` and `h` are the canvas in CSS px, `sides` how much of the look each side has, `ground` the color behind the tiles. */
    draw(w: number, h: number, tiles: Tile[], look: Look, sides: [number, number], ground?: Rgb) {
      const over = look.over ?? 0;
      const dpr = dprFor(w - over * 2);
      const [cw, ch] = [Math.round(w * dpr), Math.round(h * dpr)];
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const spare = Math.ceil(look.bend + look.blur / 2) + 2;
      const pw = Math.ceil((look.zone + over + spare * 2) * dpr);
      const wide = pw / dpr;
      if (roomSize !== `${pw} ${ch}`) {
        roomSize = `${pw} ${ch}`;
        gl.bindTexture(gl.TEXTURE_2D, room);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pw, ch, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, room, 0);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      ([-1, 1] as const).forEach((side, i) => {
        const left = side < 0 ? -spare : w + spare - wide;
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        gl.viewport(0, 0, pw, ch);
        gl.clearColor(...(ground ?? ([0, 0, 0] as Rgb)), ground ? 1 : 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(tile);
        gl.enable(gl.BLEND);
        for (const t of tiles) {
          const picture = held.get(t.key);
          if (!picture || t.x + t.w < left || t.x > left + wide) continue;
          gl.bindTexture(gl.TEXTURE_2D, picture);
          gl.uniform4f(rect, ((t.x - left) / wide) * 2 - 1, 1 - (t.y / h) * 2, (t.w / wide) * 2, (t.h / h) * 2);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.disable(gl.BLEND);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, cw, ch);
        gl.enable(gl.SCISSOR_TEST);
        const zone = Math.ceil((look.zone + over) * dpr);
        gl.scissor(side < 0 ? 0 : cw - zone, 0, zone, ch);
        gl.useProgram(smear);
        gl.bindTexture(gl.TEXTURE_2D, room);
        gl.uniform2f(u.size, w, h);
        gl.uniform2f(u.strip, left, wide);
        gl.uniform1f(u.side, side);
        gl.uniform1f(u.dpr, dpr);
        gl.uniform1f(u.zone, look.zone);
        gl.uniform1f(u.over, over);
        gl.uniform1f(u.bend, look.bend * sides[i]);
        gl.uniform1f(u.blur, look.blur * sides[i]);
        gl.uniform1f(u.apart, look.apart ? 1 : 0);
        gl.uniform1f(u.fade, look.fade ?? 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
      });
    },
  };
}

/* ── rows ── */

export type RowKind = "strip" | "kinds" | "logos";
const ROWS: Record<RowKind, (w: number) => Look> = {
  strip: (w) => ({ zone: Math.min(130, w * 0.19), bend: Math.min(20, w * 0.032), blur: Math.min(24, w * 0.036), apart: true }),
  kinds: (w) => ({ zone: Math.min(104, w * 0.17), bend: Math.min(14, w * 0.026), blur: Math.min(16, w * 0.03), apart: true }),
  logos: (w) => ({ zone: Math.min(170, w * 0.24), bend: Math.min(26, w * 0.04), blur: Math.min(44, w * 0.065), apart: false, fade: 28 }),
};
const TILES: Record<RowKind, string> = { strip: "a", kinds: "button", logos: ".mk" };

/** What may change a tile's look for a moment: a photo grows under a press. Safari says nothing but the drag when a
    pressed link is dragged off. */
const STIRS = ["pointerover", "pointerout", "pointerdown", "click", "transitionrun", "dragstart", "dragend"];
const LETS = ["pointerup", "pointercancel"];

const soft = (n: number) => {
  const t = Math.max(0, Math.min(1, n));
  return t * t * (3 - 2 * t);
};
/** A side with nothing past it stays plain, so a row at its start is the row as it was. */
export const sidesOf = (left: number, max: number): [number, number] => [soft(left / 80), soft((max - left) / 80)];

/** To a whole device pixel, where the browser puts a box. */
const snap = (n: number) => Math.round(n * devicePixelRatio) / devicePixelRatio;
const snapped = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  const [x, y] = [snap(r.left), snap(r.top)];
  return { x, y, w: snap(r.right) - x, h: snap(r.bottom) - y };
};

/** A box less its padding, on the screen. */
function inside(el: Element): Box {
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  const [l, t] = [parseFloat(s.paddingLeft), parseFloat(s.paddingTop)];
  return { x: r.left + l, y: r.top + t, w: r.width - l - parseFloat(s.paddingRight), h: r.height - t - parseFloat(s.paddingBottom) };
}

/** Every letter under `el` where the page has it, in the page's own type. */
function words(g: CanvasRenderingContext2D, el: Element, from: Box) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const style = getComputedStyle(node.parentElement!);
    g.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    g.fillStyle = style.color;
    // letter by letter: Safari's canvas has no letter spacing
    for (const one of node.textContent!.matchAll(/\S/gu)) {
      range.setStart(node, one.index);
      range.setEnd(node, one.index + one[0].length);
      const r = range.getBoundingClientRect();
      const text = style.textTransform === "uppercase" ? one[0].toUpperCase() : one[0];
      const m = g.measureText(text);
      const line = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
      g.fillText(text, r.left - from.x, snap(r.top - from.y + (r.height - line) / 2 + m.fontBoundingBoxAscent));
    }
  }
}

const dot = () => {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  return c.getContext("2d", { willReadFrequently: true })!;
};
/** Whether a photo can be copied yet: on a first visit Safari calls it loaded, and decoded, while a canvas still gets nothing. */
function copies(img: HTMLImageElement) {
  const g = dot();
  g.drawImage(img, 0, 0, 1, 1);
  return g.getImageData(0, 0, 1, 1).data[3] > 0;
}
/** The plain color the page has behind `el`. */
function groundOf(el: Element): Rgb {
  const g = dot();
  for (let at: Element | null = el; at; at = at.parentElement) {
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = getComputedStyle(at).backgroundColor;
    g.fillRect(0, 0, 1, 1);
    const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
    if (a === 255) return [r / 255, gr / 255, b / 255];
  }
  return [1, 1, 1];
}

function photo(g: CanvasRenderingContext2D, box: Element, from: Box) {
  const b = snapped(box);
  const r = { ...b, x: b.x - from.x, y: b.y - from.y };
  const style = getComputedStyle(box);
  g.save();
  g.beginPath();
  g.roundRect(r.x, r.y, r.w, r.h, parseFloat(style.borderTopLeftRadius) || 0);
  g.clip();
  g.fillStyle = style.backgroundColor;
  g.fill();
  const img = box.querySelector("img");
  if (img) {
    const look = getComputedStyle(img);
    if (!img.complete || !img.naturalWidth) {
      g.fillStyle = look.backgroundColor;
      g.fill();
    } else {
      const at = laidOut(
        r,
        { w: img.naturalWidth, h: img.naturalHeight },
        look.objectFit,
        look.objectPosition,
      );
      g.globalAlpha = parseFloat(look.opacity);
      g.drawImage(img, at.x, at.y, at.w, at.h);
    }
  }
  g.restore();
}

/** One mark in the page's ink: a drawing as it is, a masked picture filled with the ink. */
async function inked(mk: Element, w: number, h: number) {
  const { color, maskImage, webkitMaskImage } = getComputedStyle(mk);
  const img = new Image();
  const svg = mk instanceof SVGElement;
  if (svg) {
    const copy = mk.cloneNode(true) as SVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", `${w * 2}`);
    copy.setAttribute("height", `${h * 2}`);
    copy.style.color = color;
    img.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  } else img.src = /url\("?(.*?)"?\)/.exec(maskImage || webkitMaskImage)?.[1] ?? "";
  await img.decode();
  return (g: CanvasRenderingContext2D) => {
    const at = laidOut({ x: 0, y: 0, w, h }, { w: img.naturalWidth, h: img.naturalHeight }, "contain", "50% 50%");
    g.drawImage(img, at.x, at.y, at.w, at.h);
    if (svg) return;
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(-1, -1, w + 2, h + 2);
  };
}

const PAINT: Record<"strip" | "kinds", (g: CanvasRenderingContext2D, el: HTMLElement, from: Box) => void> = {
  strip(g, el, from) {
    photo(g, el.querySelector(".ph")!, from);
    words(g, el, from);
  },
  kinds(g, el, from) {
    photo(g, el, from);
    const scrim = getComputedStyle(el).getPropertyValue("--scrim");
    const shade = g.createLinearGradient(0, from.h * 0.35, 0, from.h);
    shade.addColorStop(0, `rgb(${scrim} / 0)`);
    shade.addColorStop(1, `rgb(${scrim} / .87)`);
    g.fillStyle = shade;
    g.fillRect(0, from.h * 0.35, from.w, from.h * 0.65);
    words(g, el, from);
    if (el.getAttribute("aria-pressed") !== "true") return;
    const ring = getComputedStyle(el, "::before");
    const line = parseFloat(ring.borderTopWidth);
    g.strokeStyle = ring.borderTopColor;
    g.lineWidth = line;
    g.strokeRect(line / 2, line / 2, from.w - line, from.h - line);
  },
};

/** Clear px round each tile: a pressed photo grows past its own, and an edge between two pixels is soft. */
const PAD: Record<RowKind, number> = { strip: 12, kinds: 1, logos: 1 };
/** How far a row that scrolls has its canvas drawn past each side. */
const OVER = 96;

/** The lens edges over a row that scrolls or drifts. Returns what takes them off again.
    In a row that scrolls the canvas goes along with the photos and is put back at the sides after each scroll: a phone moves the
    row before the page hears of it, and a canvas that stayed put showed the same person twice. It is solid, over the row. */
export function edgeRow(wrap: HTMLElement, row: HTMLElement, kind: RowKind): () => void {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const edges = createEdges(canvas);
  if (!edges) return () => {};
  canvas.className = "le-canvas";
  const over = document.createElement("div"); // as wide as all the row holds, so the canvas adds nothing to scroll to
  if (kind === "logos") wrap.append(canvas);
  else {
    over.className = "le-over";
    over.setAttribute("aria-hidden", "true");
    over.append(canvas);
    row.append(over);
  }

  type Item = Box & { el: HTMLElement; key: string };
  let items: Item[] = [];
  let [w, h, look] = [0, 0, ROWS[kind](1)];
  let raf = 0;
  let seen = true;
  let off = false;
  const pad = PAD[kind];
  let awake = 0; // until when a tile may still be changing under a pointer
  const drawn = new Map<string, string>(); // what each tile looked like when it was drawn
  const ready = new WeakMap<HTMLImageElement, string>(); // the file each photo can be copied from, or "" while it is asked
  let ground: Rgb = [0, 0, 0];
  const track = kind === "logos" ? row.firstElementChild! : null;
  const shift = () => (track ? row.getBoundingClientRect().left - track.getBoundingClientRect().left : snap(row.scrollLeft));

  const stop = () => {
    if (off) return;
    off = true;
    cancelAnimationFrame(raf);
    clearTimeout(wait);
    delete row.dataset.le;
    canvas.remove();
    over.remove();
    canvas.removeEventListener("webglcontextlost", stop);
    edges.free();
    row.removeEventListener("scroll", draw);
    row.removeEventListener("load", later, true);
    for (const e of STIRS) row.removeEventListener(e, stir);
    for (const e of LETS) removeEventListener(e, stir);
    for (const o of [sized, changed, themed, near]) o.disconnect();
  };

  const measure = () => {
    const from = snapped(row);
    const by = shift();
    const on = wrap.getBoundingClientRect();
    [w, h] = [row.offsetWidth, row.offsetHeight];
    look = ROWS[kind](w);
    if (track) Object.assign(canvas.style, { left: `${from.x - on.left}px`, top: `${from.y - on.top}px`, width: `${w}px`, height: `${h}px` });
    else {
      over.style.width = "0";
      over.style.width = `${row.scrollWidth}px`;
      look.over = OVER;
      Object.assign(canvas.style, { width: `${w + OVER * 2}px`, height: `${h}px` });
    }
    row.style.setProperty("--le", `${look.zone}px`);
    items = [...row.querySelectorAll<HTMLElement>(TILES[kind])].map((el, i) => {
      // a mark is zoomed, and older Safari measures it as if it were not: its cell's inside is its size
      const r = track ? inside(el.parentElement!) : snapped(el);
      // the marks' copies are one picture
      return { ...r, el, key: el.dataset.mk ?? `${i}`, x: r.x - from.x + by, y: r.y - from.y };
    });
  };

  const looks = ({ el, w: tw, h: th }: Item) => {
    const img = el.querySelector("img");
    const parts = [tw, th, dprFor(w), getComputedStyle(el.querySelector(".lbl") ?? el).color, el.getAttribute("aria-pressed")];
    if (img) parts.push(img.currentSrc, `${img.complete}`, getComputedStyle(img).opacity, img.getBoundingClientRect().width.toFixed(1));
    return parts.join();
  };
  /** Asks for a photo until it can be copied. Its side stays plain until then. */
  const ask = async (img: HTMLImageElement) => {
    const src = img.currentSrc;
    ready.set(img, "");
    await img.decode().catch(() => {});
    try {
      for (let i = 0; i < 40 && !off && img.currentSrc === src && !copies(img); i++) await new Promise((r) => setTimeout(r, 150));
      if (off) return;
      ready.set(img, copies(img) ? src : "");
    } catch {
      return stop();
    }
    later();
  };
  const paint = (t: Item) => {
    const img = track ? null : t.el.querySelector("img");
    if (img) {
      if (!img.complete) return;
      const from = ready.get(img);
      if (img.naturalWidth && from !== img.currentSrc) return from === "" ? undefined : void ask(img);
    }
    const now = looks(t);
    if (drawn.get(t.key) === now) return;
    drawn.set(t.key, now);
    const dpr = dprFor(w);
    const put = (fill: (g: CanvasRenderingContext2D) => void) => {
      const c = document.createElement("canvas");
      const [tw, th] = [t.w + pad * 2, t.h + pad * 2];
      c.width = Math.ceil(tw * dpr);
      c.height = Math.ceil(th * dpr);
      const g = c.getContext("2d")!;
      g.setTransform(c.width / tw, 0, 0, c.height / th, (pad * c.width) / tw, (pad * c.height) / th);
      fill(g);
      edges.put(t.key, c);
    };
    if (kind !== "logos") return put((g) => PAINT[kind](g, t.el, snapped(t.el)));
    inked(t.el, t.w, t.h).then(
      (fill) => {
        if (off || drawn.get(t.key) !== now) return;
        put(fill);
        later();
      },
      stop,
    );
  };

  let stale = true;
  let was = NaN;
  let moved = 0;
  let wait = 0;
  function draw() {
    if (off || !w || !seen) return;
    const by = shift();
    moved = Math.abs(by - was);
    if (track && !stale && !moved) return;
    was = by;
    const reach = look.zone + look.bend + look.blur + (look.over ?? 0);
    const there = items.map((t) => ({ ...t, x: t.x - by })).filter((t) => t.x + t.w > -reach && t.x < w + reach);
    try {
      for (const t of there) if (stale || !edges!.has(t.key)) paint(t);
    } catch {
      // a picture the browser keeps to itself: the row goes back to how it was
      return stop();
    }
    if (stale && !track) ground = groundOf(row);
    stale = false;
    const past = look.over ?? 0;
    const tiles = there.map((t) => ({ key: t.key, x: t.x - pad + past, y: t.y - pad, w: t.w + pad * 2, h: t.h + pad * 2 }));
    if (track) {
      edges!.draw(w, h, tiles, look, [1, 1]);
      if (!("le" in row.dataset) && tiles.every((t) => edges!.has(t.key))) row.dataset.le = "";
      return;
    }
    edges!.draw(w + past * 2, h, tiles, look, sidesOf(by, row.scrollWidth - row.clientWidth), ground);
    canvas.style.transform = `translateX(${by - past}px)`;
    // with a photo at a side still on its way, the row as it is
    const whole = there.every((t) => edges!.has(t.key) || t.x >= w || t.x + t.w <= 0 || (t.x >= look.zone && t.x + t.w <= w - look.zone));
    canvas.style.opacity = whole ? "1" : "0";
  }
  function tick() {
    raf = 0;
    clearTimeout(wait);
    if (performance.now() < awake) stale = true;
    draw();
    if (off || !seen || raf) return;
    // The drift alone is under a px in 40ms, so it is drawn that often and the page can rest between; a push from scroll, every frame.
    if (track && moved < 2) wait = window.setTimeout(() => (raf ||= requestAnimationFrame(tick)), 40);
    else if (track || performance.now() < awake) raf = requestAnimationFrame(tick);
  }
  /** Something changed: look at every tile again on the next frame. */
  function later() {
    stale = true;
    raf ||= requestAnimationFrame(tick);
  }
  function stir() {
    awake = performance.now() + 700;
    later();
  }
  const again = () => {
    measure();
    later();
  };
  const sized = new ResizeObserver(again);
  const changed = new MutationObserver(again);
  const themed = new MutationObserver(stir);
  const near = new IntersectionObserver((all) => {
    seen = all.at(-1)!.isIntersecting;
    if (seen) later();
  });
  sized.observe(row);
  changed.observe(track ?? row, { childList: true });
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
  near.observe(row);
  canvas.addEventListener("webglcontextlost", stop);
  row.addEventListener("scroll", draw, { passive: true });
  row.addEventListener("load", later, true);
  if (!track) {
    for (const e of STIRS) row.addEventListener(e, stir);
    // let go anywhere
    for (const e of LETS) addEventListener(e, stir);
  }
  void document.fonts.ready.then(() => {
    drawn.clear();
    if (!off) again();
  });
  return stop;
}

/* ── the photo viewer ── */

/** How hard the viewer's sides smear: nothing at rest, full once the photos are a quarter of the way or quick. */
export const rush = (away: number, speed: number, w: number) => soft(Math.max((Math.abs(away) / w) * 4, Math.abs(speed) / (w * 1.6)));

/** The lens edges over the photo viewer's track, on only while it goes sideways. */
export function edgeStage(track: HTMLElement): () => void {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const edges = createEdges(canvas);
  if (!edges) return () => {};
  canvas.className = "le-canvas le-stage";
  track.after(canvas);
  const stage = track.parentElement as HTMLDialogElement;
  let off = false;
  let raf = 0;
  let idle = 0;
  let [at, drew, speed, level] = [NaN, 0, 0, 0];

  const shown = () => [...track.querySelectorAll<HTMLElement>(".fv-ph")].map((ph) => ({ ph, img: ph.querySelector("img")! }));
  /** The photo inside its padding, as the page shows it. */
  const box = (img: HTMLImageElement): Box =>
    laidOut(inside(img), { w: img.naturalWidth, h: img.naturalHeight }, "contain", "50% 50%");
  const keyOf = (img: HTMLImageElement) => `${img.currentSrc} ${innerWidth} ${innerHeight}`;

  /** The photos on the track, readied one at a time while nothing moves. */
  const ready = async () => {
    idle = 0;
    // not on screen yet, or still growing out of its tile: its size would be wrong
    if (!stage.open || track.getAnimations({ subtree: true }).some((a) => a.playState === "running")) return soon();
    const all = shown().filter(({ img }) => img.complete && img.naturalWidth);
    edges.keep(new Set(all.map(({ img }) => keyOf(img))));
    const next = all.find(({ img }) => !edges.has(keyOf(img)));
    if (off || raf || !next) return;
    const key = keyOf(next.img);
    try {
      const to = Math.max(1, Math.round(box(next.img).w * dprFor(innerWidth)));
      const bitmap = await createImageBitmap(next.img, { resizeWidth: to, resizeQuality: "medium", premultiplyAlpha: "premultiply" });
      // a step begun meanwhile carries on as it started
      if (!off) edges.put(key, bitmap);
      bitmap.close();
    } catch {
      return stop();
    }
    soon();
  };
  const soon = () => {
    if (off || idle) return;
    idle = window.setTimeout(() => void ready(), 120);
  };

  const draw = () => {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const photos = shown();
    const x = photos[0].ph.getBoundingClientRect().left;
    const now = performance.now();
    const dt = Math.max(1, now - drew);
    // between whole photos, either way: a landed step starts again from the middle
    const near = (n: number) => n - Math.round(n / w) * w;
    if (dt > 100 || Number.isNaN(at)) speed = 0;
    else speed += ((near(x - at) / dt) * 1000 - speed) * (1 - Math.exp(-dt / 50));
    [at, drew] = [x, now];
    const e = "drop" in stage.dataset || "out" in stage.dataset ? 0 : rush(near(x), speed, w);
    const tiles = e ? photos.map(({ img }) => ({ key: keyOf(img), ...box(img) })) : [];
    // With a photo not readied yet a step goes without, and a quick run of steps lets go of the look softly.
    const all = tiles.every((t) => edges.has(t.key)) ? 1 : 0;
    level = dt > 100 || !e ? all : Math.max(0, Math.min(1, level + (all ? dt : -dt) / 120));
    const on = e > 0.002 && level > 0;
    canvas.style.visibility = on ? "visible" : "hidden";
    canvas.style.opacity = `${level}`;
    if (on)
      edges.draw(
        w,
        h,
        tiles,
        { zone: Math.min(250, w * 0.28), bend: Math.min(40, w * 0.05), blur: Math.min(44, w * 0.055), apart: true },
        [e, e],
        [0, 0, 0],
      );
    return e > 0.002;
  };
  // A frame with no move in it still counts: a finger held still, and the last of the speed.
  const tick = () => {
    raf = 0;
    if (off) return;
    if (performance.now() - drew < 5 || draw()) raf = requestAnimationFrame(tick);
    else soon();
  };
  // Right after each move, whoever made it, so the canvas and the photos are never a frame apart.
  const moved = new MutationObserver(() => {
    draw();
    if (!off) raf ||= requestAnimationFrame(tick);
  });
  moved.observe(track, { attributes: true, attributeFilter: ["style"] });
  const stop = () => {
    off = true;
    cancelAnimationFrame(raf);
    clearTimeout(idle);
    moved.disconnect();
    track.removeEventListener("load", soon, true);
    removeEventListener("resize", soon);
    canvas.removeEventListener("webglcontextlost", stop);
    edges.free();
    canvas.remove();
  };
  canvas.addEventListener("webglcontextlost", stop);
  track.addEventListener("load", soon, true);
  addEventListener("resize", soon);
  soon();
  return stop;
}
