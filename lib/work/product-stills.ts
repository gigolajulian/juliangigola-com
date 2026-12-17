/* /portfolio/product-stills: the gallery's frames, plus groups, crops and tile sizes for its layout.
   Added to the archive by lib/work/work-data.ts; the category sits after Automotive in lib/work/work.ts. */
import type { Category, Project } from "./work-types";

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

export const STILL_CATEGORY: Category = { slug: "product-stills", name: "PRODUCT STILLS", section: "WORK" };

/** The gallery as a project: the discipline and its one gallery share a slug, like Automotive and Places. */
export const PRODUCT_STILLS: Project = {
  slug: "product-stills",
  name: "PRODUCT STILLS",
  headline: null,
  intent: null,
  credits: [],
  categories: [STILL_CATEGORY],
  cover: {
    "src": "/work/product-stills/oakley-black-sweep-w640.jpg",
    "width": 640,
    "height": 853,
    "color": "#110F0E",
    "alt": "Oakley sunglasses on black, one hard light on the chrome frame"
  },
  images: [
    {
      "src": "/work/product-stills/oakley-black-sweep.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#110F0E",
      "alt": "Oakley sunglasses on black, one hard light on the chrome frame"
    },
    {
      "src": "/work/product-stills/oakley-top-down.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#1C1B17",
      "alt": "Oakley sunglasses seen from above, warm lens against cold metal"
    },
    {
      "src": "/work/product-stills/oakley-light-grey.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#BAB9B8",
      "alt": "Oakley sunglasses photographed from above on a pale grey backdrop"
    },
    {
      "src": "/work/oakley-x-nike/01.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#1A2A30",
      "alt": "Oakley shield sunglasses on a person in a black Nike hoodie, teal ground"
    },
    {
      "src": "/work/product-stills/oakley-ev-radar-blue.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#116486",
      "alt": "Blue Oakley EV Radar on a page of the PLCBO issue"
    },
    {
      "src": "/work/product-stills/oakley-ev-radar-anatomy.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#20465A",
      "alt": "Oakley EV Radar anatomy page from the PLCBO issue, callouts on the lens"
    },
    {
      "src": "/work/wired-magazine/09.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#827E87",
      "alt": "Orange WIRED mug on a rooftop table, city skyline behind"
    },
    {
      "src": "/work/wired-magazine/08.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#4A4B4C",
      "alt": "WIRED tote hung against a plain black backdrop"
    },
    {
      "src": "/work/wired-magazine/04.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#ABA79E",
      "alt": "Dog wearing a WIRED tote bag on a sunlit street"
    },
    {
      "src": "/work/wired-magazine/06.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#6C6A6B",
      "alt": "Two people with a WIRED laptop case, printed back"
    },
    {
      "src": "/work/wired-magazine/07.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#57504B",
      "alt": "Yellow bottle and striped WIRED laptop case passed across a street"
    },
    {
      "src": "/work/wired-magazine/12.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#616B81",
      "alt": "Blue WIRED mug in front of a person at a rooftop desk"
    },
    {
      "src": "/work/wired-magazine/17.jpg",
      "width": 2499,
      "height": 3499,
      "color": "#6C778A",
      "alt": "WIRED cap and blue mug beside a pencil on a desk"
    },
    {
      "src": "/work/wired-magazine/10.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#69798C",
      "alt": "Pens and a bottle thrown over a WIRED desk"
    },
    {
      "src": "/work/product-stills/wired-orange-mug.jpg",
      "width": 1662,
      "height": 2500,
      "color": "#958F8C",
      "alt": "Orange WIRED mug and a laptop on a skateboard, rooftop"
    },
    {
      "src": "/work/product-stills/wired-two-mugs-roof.jpg",
      "width": 2000,
      "height": 2500,
      "color": "#808CA0",
      "alt": "Blue and orange WIRED mugs on a rooftop table"
    },
    {
      "src": "/work/product-stills/wired-yellow-bottle.jpg",
      "width": 1786,
      "height": 2500,
      "color": "#37372F",
      "alt": "Yellow WIRED bottle held close to camera, city behind"
    },
    {
      "src": "/work/product-stills/wired-green-tote-roof.jpg",
      "width": 1786,
      "height": 2500,
      "color": "#768893",
      "alt": "Green WIRED tote held open on a rooftop"
    },
    {
      "src": "/work/product-stills/kala-mat-close.jpg",
      "width": 1669,
      "height": 2500,
      "color": "#3E2715",
      "alt": "KALA logo on a red light mat, close"
    },
    {
      "src": "/work/product-stills/kala-handheld-arm.jpg",
      "width": 2500,
      "height": 1669,
      "color": "#170704",
      "alt": "Handheld red light device glowing in a dark room"
    },
    {
      "src": "/work/product-stills/kala-red-mat.jpg",
      "width": 2500,
      "height": 1669,
      "color": "#5F3C22",
      "alt": "Person lying on a KALA red light mat in a gym"
    },
    {
      "src": "/work/product-stills/kala-handheld-chest.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#130807",
      "alt": "Handheld red light device lit red in a dark room"
    },
    {
      "src": "/work/product-stills/kala-red-panel.jpg",
      "width": 2500,
      "height": 1667,
      "color": "#360A07",
      "alt": "Standing figure between red light panels in a dark gym"
    },
    {
      "src": "/work/product-stills/kala-panel-figure.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#190806",
      "alt": "Figure in silhouette beside a red LED light panel"
    },
    {
      "src": "/work/product-stills/kala-panel-close.jpg",
      "width": 2500,
      "height": 1875,
      "color": "#3F0804",
      "alt": "Profile against a red LED panel in a dark studio, close"
    },
    {
      "src": "/work/product-stills/kala-profile-red.jpg",
      "width": 1875,
      "height": 2500,
      "color": "#270C09",
      "alt": "Profile lit red from the side against a dark ground"
    },
    {
      "src": "/work/sago/01.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#948B6F",
      "alt": "Sago leather jacket, front, standing in tall grass"
    },
    {
      "src": "/work/sago/02.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#988F7A",
      "alt": "Sago jacket from behind, SG lettering, warm backlight"
    },
    {
      "src": "/work/product-stills/hellamack-hat-three-quarter.jpg",
      "width": 2000,
      "height": 2000,
      "color": "#C3BAB1",
      "alt": "HELLAMACK cap in a three quarter view on a seamless backdrop"
    },
    {
      "src": "/work/product-stills/hellamack-patch-close.jpg",
      "width": 2000,
      "height": 2000,
      "color": "#8C7C62",
      "alt": "Embroidered World Series patch on a HELLAMACK cap, close"
    },
    {
      "src": "/work/product-stills/tee-black-roses.jpg",
      "width": 2500,
      "height": 2143,
      "color": "#968A8A",
      "alt": "Black tee with pink heart prints, styled with roses"
    },
    {
      "src": "/work/product-stills/tee-black-flat.jpg",
      "width": 2500,
      "height": 2151,
      "color": "#797374",
      "alt": "Black tee flat lay with sneakers, jeans and roses"
    },
    {
      "src": "/work/product-stills/tee-white-flat.jpg",
      "width": 2500,
      "height": 2143,
      "color": "#898083",
      "alt": "White tee flat lay with a bottle, sneakers and jeans"
    },
    {
      "src": "/work/product-stills/tee-white-roses.jpg",
      "width": 2500,
      "height": 2143,
      "color": "#E5D6D6",
      "alt": "White tee with a pink heart print, framed by roses"
    },
    {
      "src": "/work/goodcult/09.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#4B6662",
      "alt": "Black Goodcult San Jose tee with red lettering against teal"
    },
    {
      "src": "/work/goodcult/01.jpg",
      "width": 2499,
      "height": 3124,
      "color": "#778688",
      "alt": "Two models in Goodcult hoodies on a pale blue backdrop"
    }
  ],
};

/** The opening frames: one lead, two beside it. */
export const STILL_HERO: string[] = ["/work/wired-magazine/09.jpg", "/work/wired-magazine/12.jpg", "/work/product-stills/hellamack-hat-three-quarter.jpg"];
