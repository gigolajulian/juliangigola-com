/* Valgur's lighting setup as a small 3D scene, drawn as SVG paths (components/portfolio/light-plan.tsx). `scene(0)` is close to
   overhead, `scene(1)` a three-quarter view. Positions are Julian's own account plus the set photos; heights are by eye, not
   measured. Units: x right of camera, y away from camera, z up. Beam strength follows the cover photo: backlight, key, side light, clouds. */

type P3 = [number, number, number];
type P2 = [number, number];
type Lens = (p: P3) => P2;
/** `beam` is the gradient it is filled with, `light` the light it belongs to (LIGHTS, from 1). */
type Part = { cls: string; d: (P: Lens) => string; beam?: number; light?: number; from?: P3; to?: P3 };

export const VIEW = { w: 800, h: 600 };
export const LIGHTS = [
  ["Projector", "Throws the moving clouds onto the background."],
  ["Backlight", "An Aputure 1200x beside the camera, bounced off the mirror above them. It makes the beam in the cover photo."],
  ["Key", "On their left."],
  ["Side light", "On their right."],
] as const;
/** Each beam's opacity at its source and at its far end. The fifth is the 1200x on its way to the mirror. */
export const BEAMS: [number, number][] = [
  [0.15, 0.03],
  [0.9, 0.03],
  [0.32, 0.03],
  [0.2, 0.03],
  [0.75, 0.3],
];

const TAU = 6.2832;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const r = (n: number) => n.toFixed(1);

const lens = (e: number): Lens => {
  const [a, t] = [-0.5 * e, 1.06 * e];
  const [ca, sa, ct, st] = [Math.cos(a), Math.sin(a), Math.cos(t), Math.sin(t)];
  const [s, cy, cx] = [mix(0.9, 0.92, e), mix(262, 378, e), mix(400, 392, e)];
  return ([x, y, z]) => {
    const [X, Y] = [x * ca - y * sa, x * sa + y * ca];
    const k = (s * 2200) / (2200 + Y * st - z * ct * 0.35);
    return [cx + X * k, cy - (Y * ct + z * st) * k];
  };
};

const hull = (pts: P2[]): P2[] => {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (q: P2[]) => {
    const s: P2[] = [];
    for (const v of q) {
      while (s.length > 1 && turn(s[s.length - 2], s[s.length - 1], v) <= 0) s.pop();
      s.push(v);
    }
    s.pop();
    return s;
  };
  return [...half(p), ...half([...p].reverse())];
};
const join = (p: P2[]) => "M" + p.map((v) => `${r(v[0])} ${r(v[1])}`).join("L");
const line = (P: Lens, ...p: P3[]) => join(p.map(P));
const poly = (P: Lens, ...p: P3[]) => line(P, ...p) + "z";
/** The outline of a solid: the hull of its corners as seen. */
const wrap = (P: Lens, p: P3[]) => join(hull(p.map(P))) + "z";
const round = <T>(n: number, f: (c: number, s: number) => T) =>
  Array.from({ length: n }, (_, i) => f(Math.cos((i / n) * TAU), Math.sin((i / n) * TAU)));
const ring = (x: number, y: number, z: number, a: number, b: number) => round<P3>(20, (c, s) => [x + a * c, y + b * s, z]);
/** An upright disc facing along the ground direction (dx, dy). */
const disc = ([x, y, z]: P3, dx: number, dy: number, a: number) => {
  const l = Math.hypot(dx, dy);
  return round<P3>(18, (c, s) => [x - (dy / l) * c * a, y + (dx / l) * c * a, z + s * a]);
};
const box = (x: number, y: number, z: number, w: number, d: number, h: number) =>
  [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [0, h].map((k): P3 => [x + (i * w) / 2, y + (j * d) / 2, z + k])));
const ball = (P: Lens, x: number, y: number, z: number, a: number) => {
  const [X, Y] = P([x, y, z]);
  return `M${r(X - a)} ${r(Y)}a${a} ${a} 0 1 0 ${2 * a} 0a${a} ${a} 0 1 0-${2 * a} 0z`;
};

const BACK = 240;
const UP = 26;
const AIM: P3 = [0, 30, 120];
const KEY: P3 = [236, -92, 190];
const SIDE: P3 = [-236, 26, 170];
const MIRROR: P3 = [72, 150, 318];
const PROJECTOR: P3 = [0, -318, 150];
const CAMERA: P3 = [0, -140, 112];
const BIG: P3 = [142, -146, 96];
const ROCK: P2[] = [
  [-100, 32],
  [-78, 66],
  [-20, 80],
  [46, 76],
  [96, 54],
  [110, 20],
  [84, -12],
  [14, -26],
  [-60, -18],
  [-96, 2],
];

/** C-stand: three legs that leave the column at different heights, riser collars, a grip head on top. */
const cstand = (x: number, y: number, z: number): Part[] => [
  {
    cls: "stand",
    d: (P) =>
      line(P, [x, y, z], [x, y, 8]) +
      [
        [80, 36],
        [205, 27],
        [325, 18],
      ]
        .map(([a, h]) => {
          const [u, v] = [Math.cos(a / 57.3), Math.sin(a / 57.3)];
          return line(P, [x, y, h], [x + u * 13, y + v * 13, h], [x + u * 36, y + v * 36, 5], [x + u * 43, y + v * 43, 0]);
        })
        .join(""),
  },
  { cls: "stand solid", d: (P) => [0.42, 0.7].map((k) => ball(P, x, y, z * k, 2.6)).join("") + ball(P, x, y, z, 4.5) },
];
/** One of Valgur: long cloak, armored shoulders, both hands on a sword. */
const figure = (x: number, y: number, c: number): Part[] => [
  { cls: "solid", d: (P) => wrap(P, [...ring(x, y, UP, 27, 23), ...ring(x, y, UP + 58, 17, 13)]) },
  { cls: "solid", d: (P) => wrap(P, [...ring(x, y, UP + 54, 16, 12), ...ring(x, y, UP + 96, 25, 12), ...ring(x, y, UP + 106, 17, 9)]) },
  {
    cls: "",
    d: (P) =>
      line(P, [x - 22, y - 6, UP + 92], [x + c * 3 - 4, y - 22, UP + 72]) +
      line(P, [x + 22, y - 6, UP + 92], [x + c * 3 + 4, y - 22, UP + 72]),
  },
  {
    cls: "",
    d: (P) =>
      line(P, [x + c * 3, y - 22, UP + 88], [x + c * 3, y - 36, UP + 2]) +
      line(P, [x + c * 3 - 9, y - 23, UP + 76], [x + c * 3 + 9, y - 23, UP + 76]),
  },
  { cls: "head", d: (P) => ball(P, x, y - 1, UP + 121, 10) },
];
/** A lamp head on a C-stand, pointing at the pair. */
const lamp = ([x, y, z]: P3): Part[] => {
  const [dx, dy] = [AIM[0] - x, AIM[1] - y];
  const l = Math.hypot(dx, dy);
  const [u, v] = [dx / l, dy / l];
  const at = (m: number): P3 => [x + u * m, y + v * m, z];
  const [sx, sy] = at(-26);
  return [
    ...cstand(sx, sy, z - 16),
    { cls: "solid", d: (P) => wrap(P, [...disc(at(-46), u, v, 14), ...disc(at(-6), u, v, 15)]) },
    { cls: "solid", d: (P) => wrap(P, [...disc(at(-6), u, v, 15), ...disc(at(8), u, v, 24)]) },
    { cls: "faint", d: (P) => wrap(P, disc(at(8), u, v, 24)) },
  ];
};
/** A disc of the 1200x, `m` along its aim: beside the camera, tipped up at the mirror. */
const face = (m: number, a: number) => {
  const d = MIRROR.map((c, i) => c - BIG[i]);
  const [u, v, w] = d.map((c) => c / Math.hypot(...d));
  const l = Math.hypot(u, v);
  return round<P3>(18, (c, s) => [
    BIG[0] + u * m - (v / l) * c * a - ((u * w) / l) * s * a,
    BIG[1] + v * m + (u / l) * c * a - ((v * w) / l) * s * a,
    BIG[2] + w * m + l * s * a,
  ]);
};
const beam = (n: number, near: P3[], far: P3[], from: P3, to: P3, light = n): Part => ({
  cls: "",
  beam: n,
  light,
  from,
  to,
  d: (P) => wrap(P, [...near, ...far]),
});
const spill = (s: P3) => disc(AIM, AIM[0] - s[0], AIM[1] - s[1], 66);
const m = (x: number, y: number, z: number): P3 => [MIRROR[0] + x, MIRROR[1] + y, MIRROR[2] + z];
const GLASS = [m(-32, -9, -4), m(30, 7, -4), m(34, 17, 16), m(-28, 1, 16)];
const cloud = (x: number, z: number, w: number, h: number): Part => ({
  cls: "cloud",
  d: (P) =>
    line(
      P,
      ...Array.from({ length: 25 }, (_, i): P3 => {
        const t = i / 24;
        return [x + w * (t - 0.5), BACK, z + h * Math.sin(t * Math.PI) * (0.62 + 0.38 * Math.abs(Math.sin(t * 9.4)))];
      }),
    ),
});

/* back to front */
const PARTS: Part[] = [
  { cls: "floor", d: (P) => poly(P, [-310, BACK, 0], [310, BACK, 0], [310, -380, 0], [-310, -380, 0]) },
  { cls: "screen", d: (P) => poly(P, [-194, BACK, 0], [194, BACK, 0], [194, BACK, 262], [-194, BACK, 262]) },
  cloud(-96, 150, 150, 54),
  cloud(70, 186, 190, 46),
  cloud(30, 96, 240, 40),
  { cls: "edge", d: (P) => line(P, [-194, BACK, 0], [194, BACK, 0]) },
  beam(
    1,
    [PROJECTOR],
    [
      [-194, BACK, 8],
      [194, BACK, 8],
      [194, BACK, 258],
      [-194, BACK, 258],
    ],
    PROJECTOR,
    [0, BACK, 130],
  ),
  {
    cls: "solid rock",
    d: (P) =>
      wrap(
        P,
        ROCK.flatMap(([x, y]): P3[] => [
          [x * 1.08, y * 1.08, 0],
          [x, y, UP],
        ]),
      ),
  },
  { cls: "faint dash", d: (P) => poly(P, ...ROCK.map(([x, y]): P3 => [x, y, UP])) },
  ...cstand(300, 112, 300),
  { cls: "", d: (P) => line(P, [322, 108, 299], m(31, 12, 6)) },
  ...lamp(SIDE),
  beam(4, disc([SIDE[0] + 8, SIDE[1], SIDE[2]], 1, 0, 24), spill(SIDE), SIDE, [90, 30, 120]),
  beam(3, disc([KEY[0] - 7, KEY[1] + 4, KEY[2]], AIM[0] - KEY[0], AIM[1] - KEY[1], 24), spill(KEY), KEY, [-70, 60, 110]),
  beam(2, GLASS, ring(0, 26, UP, 88, 44), MIRROR, [0, 20, UP]),
  ...figure(-38, 30, 1),
  ...figure(38, 30, -1),
  beam(5, face(22, 32), GLASS, BIG, MIRROR, 2),
  { cls: "solid", d: (P) => poly(P, ...GLASS) },
  { cls: "faint", d: (P) => line(P, m(-14, -4, -4), m(-6, 7, 16)) + line(P, m(6, 1, -4), m(14, 12, 16)) },
  ...lamp(KEY),
  ...cstand(...BIG),
  { cls: "solid", d: (P) => wrap(P, [...face(-44, 17), ...face(4, 18)]) },
  { cls: "solid", d: (P) => wrap(P, [...face(4, 18), ...face(22, 32)]) },
  { cls: "faint", d: (P) => wrap(P, face(22, 32)) },
  // the camera, on a tripod
  {
    cls: "faint",
    d: (P) =>
      line(P, CAMERA, [CAMERA[0], CAMERA[1], 0]) +
      [90, 210, 330]
        .map((a) => line(P, [CAMERA[0], CAMERA[1], 26], [CAMERA[0] + 20 * Math.cos(a / 57.3), CAMERA[1] + 20 * Math.sin(a / 57.3), 0]))
        .join(""),
  },
  { cls: "solid", d: (P) => wrap(P, box(...CAMERA, 50, 28, 34)) },
  {
    cls: "solid",
    d: (P) =>
      wrap(P, [
        ...disc([CAMERA[0], CAMERA[1] + 14, CAMERA[2] + 17], 0, 1, 11),
        ...disc([CAMERA[0], CAMERA[1] + 34, CAMERA[2] + 17], 0, 1, 13),
      ]),
  },
  // the projector, on a table
  {
    cls: "faint",
    d: (P) =>
      [
        [-32, -4],
        [32, -4],
        [-32, -40],
        [32, -40],
      ]
        .map(([x, y]) => line(P, [x, PROJECTOR[1] + y, PROJECTOR[2] - 18], [x, PROJECTOR[1] + y, 0]))
        .join(""),
  },
  { cls: "solid", d: (P) => wrap(P, box(0, PROJECTOR[1] - 22, PROJECTOR[2] - 18, 78, 38, 34)) },
  {
    cls: "solid",
    d: (P) => wrap(P, [...disc([0, PROJECTOR[1] - 3, PROJECTOR[2]], 0, 1, 10), ...disc([0, PROJECTOR[1] + 6, PROJECTOR[2]], 0, 1, 11)]),
  },
];

/** Text, then per view (overhead, tilted): the point it names, its offset in px, and how much of it sits left of that point. */
type Tag = [string, P3, P3, P2, P2, number, number];
const TAGS: Tag[] = [
  ["Clouds, projected", [-194, BACK, 0], [-194, BACK, 262], [0, -24], [-10, -2], 0, 1],
  ["Mirror above", [160, 170, 300], m(34, 17, 16), [0, -34], [14, -26], 0, 0],
  ["Valgur", [0, -26, UP], [-62, -22, 0], [0, 8], [0, 10], 0.5, 0.5],
  ["Side light", [SIDE[0], SIDE[1] - 30, SIDE[2]], [SIDE[0] - 20, SIDE[1], SIDE[2] + 30], [-4, 14], [0, -20], 0.5, 0.5],
  ["Key", [KEY[0] + 14, KEY[1] - 44, KEY[2]], [KEY[0] + 24, KEY[1], KEY[2] + 30], [0, 14], [0, -20], 0.5, 0.5],
  ["Camera", [CAMERA[0] - 30, CAMERA[1], CAMERA[2]], [CAMERA[0] + 10, CAMERA[1], CAMERA[2] + 34], [-10, -8], [0, -28], 1, 0.85],
  ["Aputure 1200x", [BIG[0], BIG[1] - 40, BIG[2]], [BIG[0] - 10, BIG[1] - 40, 0], [0, 16], [0, 8], 0.4, 0.5],
  ["Projector", [44, PROJECTOR[1] - 22, PROJECTOR[2]], [-39, PROJECTOR[1] - 22, PROJECTOR[2] + 16], [10, -8], [0, -20], 0, 0.9],
];

export type Scene = {
  paths: { cls: string; d: string; beam?: number; light?: number }[];
  /** One per beam: x1, y1, x2, y2. */
  gradients: [string, string, string, string][];
  tags: { text: string; left: string; top: string; transform: string; opacity: number }[];
};

/** Everything to draw at tilt `v`, 0 to 1. */
export const scene = (v: number): Scene => {
  // it opens a fifth of the way over: from straight above, two heads on shoulders look like eyes
  const P = lens(mix(0.2, 1, v));
  const gradients: Scene["gradients"] = [];
  const paths = PARTS.map(({ cls, d, beam, light, from, to }) => {
    if (beam && from && to) gradients[beam - 1] = [...P(from), ...P(to)].map(r) as Scene["gradients"][number];
    return { cls, d: d(P), beam, light };
  });
  // the labels step back while the view turns, so they never cross what they name
  const opacity = Math.min(1, Math.max(0, Math.abs(v * 2 - 1) * 2 - 0.8));
  // offsets shrink with the box under a 390px phone, as the label type does (ds.css)
  const off = (a: number, b: number) => `calc(${r(mix(a, b, v))} * min(1px, 0.28cqw))`;
  const tags = TAGS.map(([text, a, b, o, q, s, z]) => {
    const [x, y] = P(a.map((c, i) => mix(c, b[i], v)) as P3);
    return {
      text,
      left: `${((x / VIEW.w) * 100).toFixed(2)}%`,
      top: `${((y / VIEW.h) * 100).toFixed(2)}%`,
      transform: `translate(${off(o[0], q[0])}, ${off(o[1], q[1])}) translateX(${r(-mix(s, z, v) * 100)}%)`,
      opacity,
    };
  });
  return { paths, gradients, tags };
};
