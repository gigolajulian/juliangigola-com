/* ── comp cards ───────────────────────────────────────────────────
 * Model comp cards at the foot of a delivery: the client picks a layout,
 * swaps which of his finals fill each slot and downloads a print PDF.
 * One description per layout, in points (72 an inch, y down, text y is the
 * baseline), read by the preview (SVG, same numbers) and the PDF
 * (`comp-card-pdf.ts`), so the two cannot drift. Every photo slot is 3:4,
 * the finals' own crop (Julian, 2026-12-12). Designs from the artifact
 * "Eve digital: crop check"; Inter Tight for names, Plex Mono for the rest.
 * ─────────────────────────────────────────────────────────────── */

export type Slot = { t: "p"; x: number; y: number; w: number; h: number };
export type Text = {
  t: "x";
  /** A field (`name`, `role`, `contact`, `credit`, `date`, `name1`, `name2`, `line1`, `line2`), `$<stat>` for a stat's value, else literal. */
  v: string;
  x: number;
  y: number;
  s: number;
  f: "d" | "m";
  wt: 500 | 900;
  c: string;
  a: "l" | "r" | "c";
  /** Tracking in em. */
  tr: number;
  up?: boolean;
};
export type Layout = {
  label: string;
  size: [number, number];
  /** One ground per page; white when absent. */
  bg?: string;
  /** Photos run off the edge: the PDF adds 1/8 in bleed. */
  bleed?: boolean;
  pages: (Slot | Text)[][];
};

/** What Julian sets per delivery (`comp-card-data.ts`). Picks are camera file names, without the extension. */
export type CompData = {
  name: string;
  role: string;
  stats: [string, string][];
  /** Metric beside the first stats on the agency card. */
  cm?: Record<string, string>;
  email: string;
  ig: string;
  credit: string;
  date: string;
  picks: Record<LayoutKey, string[]>;
  /** The cards offered as ready-made PDFs. */
  ready: LayoutKey[];
};
/** The client's own changes. Photos are final ids, one per slot. */
export type CompOpts = { email: string; ig: string; credit: boolean; date: boolean };

const P = (x: number, y: number, w: number): Slot => ({ t: "p", x, y, w, h: (w * 4) / 3 });
const T = (v: string, x: number, y: number, s: number, o: Partial<Text> = {}): Text => ({
  t: "x",
  v,
  x,
  y,
  s,
  f: "m",
  wt: 500,
  c: "#111111",
  a: "l",
  tr: 0,
  ...o,
});
const N = (x: number, y: number, s: number, o: Partial<Text> = {}) => T("name", x, y, s, { f: "d", wt: 900, tr: -0.02, ...o });
const R = (x: number, y: number, o: Partial<Text> = {}) => T("role", x, y, 6.5, { tr: 0.16, up: true, ...o });
const GREY = "#777777";
/* The credit is 3/4 of the small type around it (Julian, 2026-12-12: "can you make my credit smaller"). */
const foot = (y: number, W: number, o: Partial<Text> = {}) => [
  T("contact", 18, y, 6, { c: GREY, ...o }),
  T("credit", W - 18, y, 4.5, { a: "r", c: GREY, up: true, tr: 0.08, ...o }),
];
/** Ten stats in a grid: a small grey label over each value. */
function stats(x: number, y: number, w: number, cols: number, rowH: number, s: number, c = "#111111", lc = "#888888") {
  return Array.from({ length: 10 }, (_, i) => {
    const cx = x + (i % cols) * (w / cols),
      cy = y + Math.floor(i / cols) * rowH;
    return [T(`@${i}`, cx, cy, s * 0.62, { c: lc, up: true, tr: 0.12 }), T(`$${i}`, cx, cy + s * 1.15, s, { c })];
  }).flat();
}

export const LAYOUTS = {
  A: {
    label: "Classic",
    size: [396, 612],
    pages: [
      [P(18, 18, 360), N(18, 540, 34), R(18, 557), ...foot(594, 396)],
      [N(18, 38, 15), P(18, 52, 237.5), P(261.5, 52, 116.5), P(261.5, 213.3, 116.5), ...stats(18, 400, 360, 5, 40, 9), ...foot(594, 396)],
    ],
  },
  B: {
    label: "Headshot",
    size: [396, 612],
    bleed: true,
    pages: [
      [P(0, 0, 396), N(18, 570, 30), R(18, 587), T("credit", 378, 587, 4.5, { a: "r", c: GREY, up: true, tr: 0.08 })],
      [
        N(18, 38, 18),
        T("contact", 378, 30, 6, { a: "r", c: GREY }),
        T("credit", 378, 40, 4.5, { a: "r", c: GREY, up: true, tr: 0.08 }),
        P(18, 52, 177),
        P(201, 52, 177),
        P(18, 294, 177),
        P(201, 294, 177),
        ...stats(18, 550, 360, 5, 30, 8),
      ],
    ],
  },
  C: {
    label: "Dark",
    size: [396, 612],
    bg: "#0d0d0d",
    bleed: true,
    pages: [
      [N(18, 46, 24, { c: "#ecebe8", tr: 0.18 }), R(18, 66, { c: "#9a9a96" }), P(0, 84, 396)],
      [
        P(18, 18, 177),
        P(201, 18, 177),
        P(18, 260, 116),
        P(140, 260, 116),
        P(262, 260, 116),
        ...stats(18, 446, 360, 5, 36, 8.5, "#ecebe8", "#7c7f88"),
        ...foot(594, 396, { c: "#7c7f88" }),
      ],
    ],
  },
  D: {
    label: "Agency",
    size: [396, 612],
    pages: [
      [P(18, 18, 360), N(18, 540, 22, { wt: 500, tr: 0.32, up: true }), R(18, 557)],
      [
        N(18, 36, 13, { wt: 500, tr: 0.32, up: true }),
        P(18, 50, 177),
        P(201, 50, 177),
        P(18, 292, 177),
        P(201, 292, 177),
        T("line1", 198, 552, 6.5, { a: "c", up: true }),
        T("line2", 198, 566, 6.5, { a: "c", up: true }),
        T("contact", 198, 580, 6, { a: "c", c: "#999999" }),
        T("credit", 18, 596, 4.5, { c: "#999999", up: true, tr: 0.08 }),
        T("date", 378, 596, 6, { a: "r", c: "#999999", up: true, tr: 0.08 }),
      ],
    ],
  },
  E: {
    label: "Landscape",
    size: [792, 612],
    pages: [
      [
        P(24, 24, 423),
        N(471, 72, 30, { wt: 500, tr: 0.3, up: true }),
        R(471, 90),
        P(471, 108, 144),
        P(624, 108, 144),
        P(471, 309, 144),
        P(624, 309, 144),
        ...stats(471, 526, 297, 5, 32, 8),
        T("contact", 471, 584, 6.5, { c: GREY }),
        T("credit", 471, 596, 4.9, { c: GREY, up: true, tr: 0.08 }),
      ],
    ],
  },
  F: {
    label: "Portrait",
    size: [612, 792],
    pages: [
      [
        P(24, 24, 372),
        N(414, 290, 40, { v: "name1" }),
        N(414, 330, 40, { v: "name2" }),
        R(414, 348),
        ...stats(414, 380, 174, 2, 28, 9),
        P(24, 540, 136.5),
        P(166.5, 540, 136.5),
        P(309, 540, 136.5),
        P(451.5, 540, 136.5),
        T("contact", 24, 762, 6.5, { c: GREY }),
        T("credit", 588, 762, 4.9, { a: "r", c: GREY, up: true, tr: 0.08 }),
      ],
    ],
  },
} satisfies Record<string, Layout>;

export type LayoutKey = keyof typeof LAYOUTS;
export const LAYOUT_KEYS = Object.keys(LAYOUTS) as LayoutKey[];
export const isLayout = (k: unknown): k is LayoutKey => typeof k === "string" && Object.hasOwn(LAYOUTS, k);
export const slotsOf = (k: LayoutKey) => (LAYOUTS[k] as Layout).pages.flat().filter((e): e is Slot => e.t === "p");
export const sizeLabel = (k: LayoutKey) => {
  const [w, h] = LAYOUTS[k].size;
  return `${w / 72} × ${h / 72} in`;
};
export const sides = (k: LayoutKey) => LAYOUTS[k].pages.length;

/** Fields the client may edit, under this many characters. */
export const MAX_FIELD = 80;

/** A text element's words, or "" to leave it off. */
export function textOf(e: Text, d: CompData, o: CompOpts) {
  const word = (v: string) => {
    const stat = /^([@$])(\d)$/.exec(v);
    if (stat) {
      const s = d.stats[Number(stat[2])];
      return s ? s[stat[1] === "@" ? 0 : 1] : "";
    }
    const half = d.name.trim().split(/\s+/);
    const four = d.stats.slice(0, 4),
      rest = d.stats.slice(4);
    switch (v) {
      case "name":
        return d.name;
      case "name1":
        return half[0] ?? "";
      case "name2":
        return half.slice(1).join(" ");
      case "role":
        return d.role;
      case "contact":
        return [o.email.trim(), o.ig.trim()].filter(Boolean).join(" · ");
      case "credit":
        return o.credit ? d.credit : "";
      case "date":
        return o.date ? d.date : "";
      case "line1":
        return four.map(([k, x]) => `${k} ${x}${d.cm?.[k] ? ` (${d.cm[k]})` : ""}`).join(" · ");
      case "line2":
        return rest.map(([k, x]) => `${k} ${x}`).join(" · ");
      default:
        return v;
    }
  };
  const t = word(e.v);
  return e.up ? t.toUpperCase() : t;
}

/** Whether a layout prints this field at all: the builder offers its switch only then. */
export const uses = (k: LayoutKey, v: string) => (LAYOUTS[k] as Layout).pages.flat().some((e) => e.t === "x" && e.v === v);

/** A client's typed field, made safe to print: printable, one line, short. */
export const cleanField = (s: unknown) =>
  typeof s === "string"
    ? s
        .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
        .trim()
        .slice(0, MAX_FIELD)
    : "";
