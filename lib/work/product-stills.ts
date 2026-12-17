/* /portfolio/product-stills: groups, crops and tile sizes for its layout.
   The frames, with alt text, are the PRODUCT STILLS project in lib/work/work-data.ts; the chip is placed in lib/work/work.ts. */
export type StillSize = "" | "w" | "t" | "b";
export type Still = { src: string; crop: string; size: StillSize };
export type StillGroup = { name: string; meta: string; frames: Still[] };

/** The first frame of a group is its cover: a 2 by 2 tile. A size of w is 2 by 1, t is 1 by 2, b is 2 by 2. */
export const STILL_GROUPS: StillGroup[] = [
  {
    name: "Oakley",
    meta: "2026",
    frames: [
      { src: "/work/product-stills/oakley-black-sweep.jpg", crop: "98.7% 34.1%", size: "" },
      { src: "/work/product-stills/oakley-top-down.jpg", crop: "0% 52%", size: "b" },
      { src: "/work/product-stills/oakley-light-grey.jpg", crop: "46.1% 48.6%", size: "t" },
      { src: "/work/oakley-x-nike/01.jpg", crop: "49.9% 17.2%", size: "t" },
      { src: "/work/product-stills/oakley-ev-radar-blue.jpg", crop: "31.1% 18.4%", size: "" },
      { src: "/work/product-stills/oakley-ev-radar-anatomy.jpg", crop: "47.2% 34.1%", size: "w" },
    ],
  },
  {
    name: "WIRED merch",
    meta: "2024",
    frames: [
      { src: "/work/wired-magazine/09.jpg", crop: "96.2% 65.3%", size: "" },
      { src: "/work/wired-magazine/08.jpg", crop: "50% 53.4%", size: "" },
      { src: "/work/wired-magazine/04.jpg", crop: "50.1% 71.7%", size: "" },
      { src: "/work/wired-magazine/06.jpg", crop: "51.4% 68.1%", size: "" },
      { src: "/work/wired-magazine/07.jpg", crop: "49.1% 42.2%", size: "" },
      { src: "/work/wired-magazine/12.jpg", crop: "50% 50%", size: "" },
      { src: "/work/wired-magazine/17.jpg", crop: "50% 50%", size: "" },
      { src: "/work/wired-magazine/10.jpg", crop: "49.8% 25.7%", size: "" },
      { src: "/work/product-stills/wired-orange-mug.jpg", crop: "44.6% 55.6%", size: "" },
      { src: "/work/product-stills/wired-two-mugs-roof.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/wired-yellow-bottle.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/wired-green-tote-roof.jpg", crop: "63.6% 81.5%", size: "" },
    ],
  },
  {
    name: "Kala x Sharks",
    meta: "2025",
    frames: [
      { src: "/work/product-stills/kala-mat-close.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/kala-handheld-arm.jpg", crop: "50.8% 34.3%", size: "" },
      { src: "/work/product-stills/kala-red-mat.jpg", crop: "61.5% 54.1%", size: "w" },
      { src: "/work/product-stills/kala-handheld-chest.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/kala-red-panel.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/kala-panel-figure.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/kala-panel-close.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/kala-profile-red.jpg", crop: "49.9% 80.6%", size: "t" },
    ],
  },
  {
    name: "Apparel",
    meta: "Sago, Goodcult, HELLAMACK, Tee drop · 2023–2025",
    frames: [
      { src: "/work/sago/01.jpg", crop: "47.8% 57%", size: "" },
      { src: "/work/sago/02.jpg", crop: "7.4% 26.8%", size: "" },
      { src: "/work/product-stills/hellamack-hat-three-quarter.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/hellamack-patch-close.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/tee-black-roses.jpg", crop: "50% 50%", size: "" },
      { src: "/work/product-stills/tee-black-flat.jpg", crop: "50% 50%", size: "w" },
      { src: "/work/product-stills/tee-white-flat.jpg", crop: "57.5% 43.5%", size: "" },
      { src: "/work/product-stills/tee-white-roses.jpg", crop: "53% 29.1%", size: "b" },
      { src: "/work/goodcult/09.jpg", crop: "68.5% 0%", size: "b" },
      { src: "/work/goodcult/01.jpg", crop: "49.6% 50.2%", size: "b" },
    ],
  },
];

/** The opening frames: one lead, two beside it. */
export const STILL_HERO: string[] = ["/work/wired-magazine/09.jpg", "/work/wired-magazine/12.jpg", "/work/product-stills/hellamack-hat-three-quarter.jpg"];
