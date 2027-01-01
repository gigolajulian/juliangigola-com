/** What the two lens effects share: the photo notice's glass (lens-glass.ts) and the lens edges (lens-edges.ts). */

export const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0, 1); }`;

/** One triangle over the whole canvas, run through this fragment shader. Null if the browser will not build it. */
export function link(gl: WebGL2RenderingContext, frag: string, vert = VERT) {
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "a");
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** The corners every program draws. */
export function corners(gl: WebGL2RenderingContext) {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

export type Box = { x: number; y: number; w: number; h: number };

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
