/** A pane of clear glass over one photograph, drawn in WebGL: the rim bends the photo by Snell's law, and toward the left and
    right edges it stretches, smears sideways and splits into red and blue. Where the pane hangs off the photo it is
    see-through, so the page shows. Loaded on the first right click (components/site/photo-notice.tsx), never with the page. */

/** Room round the pane for its shadow, in CSS px. */
export const PAD = 48;

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0, 1); }`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D photo;
uniform vec2 canvas;  // the canvas, CSS px
uniform vec2 origin;  // its top left in the viewport
uniform vec2 halfSize; // half the pane
uniform vec4 drawn;   // the whole picture as laid out: x, y, width, height
uniform vec4 seen;    // the part its element shows: left, top, right, bottom
uniform float dpr, radius, tint, lens;
out vec4 result;

float pane(vec2 p) {
  vec2 q = abs(p) - halfSize + radius;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
}
// Premultiplied, and nothing past the photo's own edge.
vec4 look(vec2 p) {
  vec2 in2 = smoothstep(vec2(-.5), vec2(.5), p - seen.xy) * smoothstep(vec2(-.5), vec2(.5), seen.zw - p);
  return vec4(texture(photo, (p - drawn.xy) / drawn.zw).rgb, 1) * in2.x * in2.y;
}
void main() {
  vec2 at = vec2(gl_FragCoord.x, canvas.y * dpr - gl_FragCoord.y) / dpr, c = at - canvas * .5;
  float d = pane(c), inside = 1. - smoothstep(-.6, .6, d);
  float shadow = .3 * exp(-max(pane(c - vec2(0, 7)), 0.) / 13.) * (1. - inside);
  // gone by the canvas edge, so the shadow never ends in a line
  vec2 edge = min(at, canvas - at);
  shadow *= smoothstep(0., 14., min(edge.x, edge.y));
  if (inside <= 0.) { result = vec4(0, 0, 0, shadow); return; }

  vec2 e = vec2(.5, 0);
  vec2 n = vec2(pane(c + e.xy) - pane(c - e.xy), pane(c + e.yx) - pane(c - e.yx));
  n /= max(length(n), 1e-4);
  // a rounded rim and a flat face, glass at index 1.5
  float t = clamp(-d / min(20., radius * .8), 0., 1.), u = 1. - t;
  float h = pow(max(1. - u * u * u * u, 1e-4), .25), slope = atan(u * u * u / (h * h * h) * .9);
  vec2 q = origin + at - n * tan(slope - asin(sin(slope) / 1.5)) * (7. + 13. * h);

  // the sides: 0 in the middle, 1 at the left and right edge
  float side = sign(c.x), v = clamp(1. - (halfSize.x - abs(c.x)) / min(64., halfSize.x * .55), 0., 1.);
  v = v * v * (3. - 2. * v) * lens;
  q.x -= side * v * v * 26.;
  // one sideways smear, red at its inner end and blue at its outer end; the jitter hides the steps
  float jitter = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5;
  vec3 color = vec3(0), sum = vec3(0);
  float cover = 0.;
  for (int i = 0; i < 20; i++) {
    float s = (float(i) + .5 + jitter) / 20.;
    vec3 w = (vec3(s) - vec3(.22, .5, .78)) / .2;
    w = exp(-w * w);
    vec4 k = look(q + vec2(side * (s - .5) * v * 30., 0));
    color += w * k.rgb; cover += w.g * k.a; sum += w;
  }
  color /= sum; cover /= sum.g;

  float dark = tint * (.72 + .28 * t);
  color = mix(color, vec3(.043, .039, .035), dark);
  cover = mix(cover, 1., dark);
  float l = dot(n, normalize(vec2(-.55, -.84)));
  float lit = pow(max(l, 0.), 2.2) * .85 + pow(max(-l, 0.), 3.) * .42 + .07;
  float shine = smoothstep(-2., -.5, d) * lit * .8 + exp(d / 5.) * lit * .13;
  color += shine; cover = min(1., cover + shine);
  result = vec4(color * inside, cover * inside + shadow);
}`;

export type Box = { x: number; y: number; w: number; h: number };
/** The pane by its middle, and the part of the photo the page shows. */
type Frame = Box & { seen: Box; lens: number; tint: number };

/** Where the whole picture lies, cut off by its element or not: `object-fit` and `object-position`, worked out. */
export function laidOut(box: Box, natural: { w: number; h: number }, fit: string, position: string): Box {
  if (fit === "fill" || !fit) return box;
  const by = fit === "cover" ? Math.max : Math.min;
  const scale = fit === "none" ? 1 : by(box.w / natural.w, box.h / natural.h);
  const w = natural.w * scale;
  const h = natural.h * scale;
  const place = (p: string | undefined, room: number) => {
    const n = parseFloat(p ?? "50%");
    if (Number.isNaN(n)) return room / 2;
    return p?.endsWith("px") ? n : (room * n) / 100;
  };
  const [px, py] = position.split(" ");
  return { x: box.x + place(px, box.w - w), y: box.y + place(py, box.h - h), w, h };
}

/** How dark the glass has to be for white words to pass 4.5 on it: the brighter the photo, the deeper. */
export const tintFor = (brightest: number) => Math.max(0.16, Math.min(0.62, 1 - 104 / Math.max(brightest, 1)));

const MAP = 48;

/** The glass on this canvas, which is the pane at rest plus `PAD` all round. Null without WebGL2. */
export function createLens(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, FRAG],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = {
    canvas: at("canvas"), origin: at("origin"), halfSize: at("halfSize"), drawn: at("drawn"), seen: at("seen"),
    dpr: at("dpr"), radius: at("radius"), tint: at("tint"), lens: at("lens"),
  };

  let img: HTMLImageElement | null = null;
  let src = "";
  let light: Uint8ClampedArray | null = null;
  let fit = "";
  let position = "";

  let coming: { img: HTMLImageElement; src: string; done: Promise<boolean> } | null = null;

  /** The whole picture as it lies now, its cropped parts too. */
  const lies = () => {
    const r = img!.getBoundingClientRect();
    return laidOut({ x: r.left, y: r.top, w: r.width, h: r.height }, { w: img!.naturalWidth, h: img!.naturalHeight }, fit, position);
  };

  const load = async (next: HTMLImageElement, from: string, latest: () => boolean) => {
    const style = getComputedStyle(next);
    const r = next.getBoundingClientRect();
    const size = laidOut({ x: 0, y: 0, w: r.width, h: r.height }, { w: next.naturalWidth, h: next.naturalHeight }, style.objectFit, style.objectPosition);
    try {
      // At the size it is shown. Not capped by `naturalWidth`: with a srcset that is the slot's width, not the file's. Chrome
      // decodes this on the main thread, which is why the first of the two clicks asks for it, while nothing moves.
      const resizeWidth = Math.max(1, Math.min(4096, Math.round(size.w * Math.min(2, devicePixelRatio || 1))));
      const bitmap = await createImageBitmap(next, { resizeWidth, resizeQuality: "medium" });
      if (!latest()) {
        bitmap.close();
        return false;
      }
      const small = document.createElement("canvas");
      small.width = small.height = MAP;
      const g = small.getContext("2d", { willReadFrequently: true });
      if (!g) return false;
      g.drawImage(bitmap, 0, 0, MAP, MAP);
      const pixels = g.getImageData(0, 0, MAP, MAP).data;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      bitmap.close();
      light = pixels;
    } catch {
      // Another site's photo, or a browser that refuses: the plain plate says it instead.
      return false;
    }
    img = next;
    src = from;
    fit = style.objectFit;
    position = style.objectPosition;
    return true;
  };

  return {
    /** Put this photo behind the glass. False if the browser will not hand over its pixels. */
    take(next: HTMLImageElement): Promise<boolean> {
      const from = next.currentSrc;
      if (gl.isContextLost() || !next.complete || !next.naturalWidth) return Promise.resolve(false);
      if (coming?.img === next && coming.src === from) return coming.done;
      // Only the last photo asked for is kept, however long an earlier one takes.
      const ask = { img: next, src: from, done: Promise.resolve(false) };
      coming = ask;
      ask.done = load(next, from, () => coming === ask);
      return ask.done;
    },

    /** The photo is still there, and still the same one. */
    holds: () => !!img?.isConnected && img.currentSrc === src,

    lost: () => gl.isContextLost(),

    /** The tint for a pane at this place, `x` and `y` its middle. */
    tintAt(x: number, y: number, seen: Box) {
      if (!img || !light) return 0.62;
      const [w, h] = [canvas.offsetWidth - PAD * 2, canvas.offsetHeight - PAD * 2];
      // Hanging off the photo, it is over the page, which may be white.
      if (x - w / 2 < seen.x || y - h / 2 < seen.y || x + w / 2 > seen.x + seen.w || y + h / 2 > seen.y + seen.h) return 0.62;
      const drawn = lies();
      const cell = (n: number) => Math.max(0, Math.min(MAP - 1, Math.floor(n * MAP)));
      let brightest = 0;
      for (let row = cell((y - h / 2 - drawn.y) / drawn.h); row <= cell((y + h / 2 - drawn.y) / drawn.h); row++)
        for (let col = cell((x - w / 2 - drawn.x) / drawn.w); col <= cell((x + w / 2 - drawn.x) / drawn.w); col++) {
          const i = (row * MAP + col) * 4;
          brightest = Math.max(brightest, 0.3 * light[i] + 0.59 * light[i + 1] + 0.11 * light[i + 2]);
        }
      return tintFor(brightest);
    },

    draw(f: Frame) {
      if (!img) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const [cw, ch] = [canvas.offsetWidth, canvas.offsetHeight];
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      const drawn = lies();
      const { seen } = f;
      gl.uniform2f(u.canvas, cw, ch);
      gl.uniform2f(u.origin, f.x - cw / 2, f.y - ch / 2);
      gl.uniform2f(u.halfSize, f.w / 2, f.h / 2);
      gl.uniform4f(u.drawn, drawn.x, drawn.y, drawn.w, drawn.h);
      gl.uniform4f(u.seen, seen.x, seen.y, seen.x + seen.w, seen.y + seen.h);
      gl.uniform1f(u.dpr, dpr);
      gl.uniform1f(u.radius, Math.min(30, f.w / 2, f.h / 2));
      gl.uniform1f(u.tint, f.tint);
      gl.uniform1f(u.lens, f.lens);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

export type Lens = NonNullable<ReturnType<typeof createLens>>;
