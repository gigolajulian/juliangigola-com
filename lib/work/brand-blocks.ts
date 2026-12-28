import { getProject } from "@/lib/work/work";
import type { Frame, Project } from "@/lib/work/work-types";

/* /brand-campaigns (components/portfolio/brand-blocks.tsx): one block per brand, three frames each.
   Config only: the frames' sizes, alt and colour come from the project data, so nothing here is measured by hand. */

/** The line under the title: the first sentence reads in full ink. */
export const BRAND_INTRO = ["Campaigns for brands, labels and small businesses.", "I shoot and direct them from first idea to final frame."] as const;

/** Where "Inquire about a campaign" goes. The BACKEND lane is building the route; until it exists this is the one place it is named. */
export const BRAND_INQUIRY_HREF = "/brand-inquiry";

/** The one line every block gives its role in, unless the brand says otherwise. */
const ROLE = "Photography and direction";

/** One piece of a brand's mark, drawn left to right. */
export type MarkPart =
  /** A mark from `CLIENT_MARKS` (the home's client row), in the text colour. `cap` limits a wide one (px). */
  | { client: string; cap?: { h: number; w: number } }
  /** A file in `public/brands/`: the text colour through its alpha, or its own colours when `colour`. `height` in px. */
  | { src: string; w: number; h: number; height?: number; colour?: boolean }
  /** Typeset, until the brand's own mark arrives. */
  | { text: string }
  | "rule"
  | "x";

export type Brand = {
  /** The project this block opens. */
  slug: string;
  /** Lead frame, then the two others, as `/work/<project>/<NN>.jpg`. A frame may come from another project. */
  frames: [string, string, string];
  /** Shown instead of the project's name. */
  name?: string;
  /** Spec work, so the block says so. */
  spec?: boolean;
  /** What I did on it, where it is not the usual photography and direction. */
  role?: string;
  /** The year the photos were taken (2026-12-27, from the originals' capture dates); a span where the page holds more
      than one shoot. Unset stays off the page: never a guess. */
  year?: string;
  /** What the client used the photos for, from Julian or the project's case study. Spec work has none. */
  use?: string;
  /** Null: no mark, the name is set as one. */
  mark: MarkPart[] | null;
};

/* Kala's hand mark, Julian's file. */
const KALA_MARK: MarkPart = { src: "/brands/kala.png", w: 512, h: 475, height: 32, colour: true };

const f = (slug: string, ...n: string[]) => n.map((x) => `/work/${slug}/${x}.jpg`) as [string, string, string];

/* The order of /portfolio?d=campaigns (lib/work/portfolio-order.json). sector-07 has no block of its own: its
   frame is the ukiyosunknown block's third, and its project page and its place in the index stay. */
export const BRANDS: Brand[] = [
  { slug: "paradox", frames: f("paradox", "01", "03", "11"), year: "2026", use: "Social media and web", mark: [{ client: "paradox" }] },
  { slug: "wired-magazine", frames: f("wired-magazine", "05", "03", "15"), year: "2024", use: "Merch release", mark: [{ client: "wired-magazine" }] },
  { slug: "sago", frames: f("sago", "01", "03", "12"), year: "2022–2024", use: "Social media and online store", mark: [{ client: "sago" }] },
  {
    slug: "oakley-x-nike",
    frames: f("oakley-x-nike", "01", "02", "06"),
    spec: true,
    year: "2024–2025",
    mark: [
      { src: "/brands/oakley.svg", w: 641, h: 240, height: 26 },
      "rule",
      { src: "/brands/nike.svg", w: 1000, h: 356, height: 22 },
    ],
  },
  { slug: "diesel", frames: f("diesel", "03", "01", "07"), year: "2026", spec: true, role: "Photography", mark: [{ src: "/brands/diesel.png", w: 600, h: 334, colour: true }] },
  {
    slug: "ukiyosunknown",
    frames: ["/work/ukiyosunknown/01.jpg", "/work/ukiyosunknown/02.jpg", "/work/sector-07/02.jpg"],
    year: "2025", use: "Clothing drop",
    mark: [{ client: "ukiyosunknown" }],
  },
  { slug: "jubo", frames: f("jubo", "03", "01", "04"), year: "2023", use: "Clothing drop", mark: [{ client: "jubo" }] },
  {
    slug: "kala-x-sharks",
    frames: f("kala-x-sharks", "09", "01", "05"),
    year: "2025",
    use: "Merch release",
    mark: [KALA_MARK, "x", { src: "/brands/sharks-icon.png", w: 500, h: 500, colour: true }],
  },
  { slug: "goodcult", frames: f("goodcult", "01", "04", "14"), year: "2025", use: "Clothing drop", mark: [{ client: "goodcult", cap: { h: 20, w: 110 } }] },
  /* nabu's 79 is a file on disk but not a frame in the project data, so the third pick (32) stands in. */
  { slug: "nabu", frames: f("nabu", "57", "02", "32"), year: "2025", use: "Clothing drop", mark: null },
  { slug: "the-den-talkshow", frames: f("the-den-talkshow", "01", "02", "07"), year: "2024", use: "Social media and YouTube", mark: [{ src: "/brands/den.png", w: 400, h: 400 }] },
  { slug: "glare", frames: f("glare", "01", "02", "04"), year: "2026", use: "Clothing drop", name: "ANGELIQUE BOUTIQUE", mark: null },
  { slug: "sols", frames: f("sols", "01", "02", "07"), year: "2017", use: "Clothing drop", mark: [{ client: "sols" }] },
  { slug: "hua", frames: f("hua", "16", "04", "15"), year: "2026", use: "Clothing drop", mark: [{ client: "hua" }] },
  { slug: "hellamack", frames: f("hellamack", "01", "02", "05"), year: "2023", use: "Clothing drop", mark: null },
];

const SPEC = new Set(BRANDS.filter((b) => b.spec).map((b) => b.slug));

/** Spec work: shot for the portfolio, not hired by the brand. */
export const isSpec = (slug: string) => SPEC.has(slug);

/** A project's label, saying so when the project is spec work: "Campaign · spec", as long as "Brand Campaigns", so it
    fits the one-line captions on a phone (the longer label lost the word "spec" to the ellipsis at 390). */
export const withSpec = (slug: string, label: string) => (isSpec(slug) ? `${label.replace("Brand Campaigns", "Campaign")} · spec` : label);

/** How many brands hired me, and how many are spec. */
export const brandCounts = (brands: Pick<Brand, "spec">[]) => {
  const spec = brands.filter((b) => b.spec).length;
  return { campaigns: brands.length - spec, spec };
};

export type BrandBlock = Brand & { project: Project; label: string; shots: Frame[]; line: string };

/** A block's role, year and use, one line: "Photography and direction · 2024 · Merch release". Diesel's direction was Lynette's. */
export const brandLine = (b: Pick<Brand, "role" | "year" | "use">) => [b.role ?? ROLE, b.year, b.use].filter(Boolean).join(" · ");

/** A frame by its path, from the project folder it names. */
export const frameAt = (src: string): Frame | undefined => getProject(src.split("/")[2])?.images.find((x) => x.src === src);

/** The blocks with their projects and frames resolved; one whose project or frame is gone is left out, not drawn broken. */
export const brandBlocks = (): BrandBlock[] =>
  BRANDS.flatMap((b) => {
    const project = getProject(b.slug);
    const shots = b.frames.map(frameAt);
    if (!project || shots.some((s) => !s)) return [];
    return [{ ...b, project, label: b.name ?? project.name, shots: shots as Frame[], line: brandLine(b) }];
  });

/** Which of a block's frames (0 is the lead) come left to right: the lead at the left, right, then middle, block by block. */
export const frameOrder = (i: number): number[] => [[0, 1, 2], [1, 2, 0], [1, 0, 2]][i % 3];
