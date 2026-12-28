/* v4 homepage (docs/mt-decisions.md): the copy and picks this
   screen owns. Client-safe: no lib/work import. Frames that need project data
   (names, ratios) are resolved on the server in `lib/home/server.ts` (`HOME_DATA`). */
import { LENGTH, priceLabel, SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { DEPOSIT } from "@/lib/leads/deposit-terms";
import type { SHOOT_TYPES } from "@/lib/leads/enquiry";

/** A photo with its caption: `ratio` is height / width. */
export type HomeFrame = { src: string; name: string; meta: string; slug: string; ratio: number };
/** A gallery frame (ds): the project's name, and where a phone holds the frame sideways (percent). */
export type HomeGalFrame = HomeFrame & { title: string; x: number };
export type HomeFilm = {
  id: string;
  title: string;
  kind: string;
  client: string;
  poster: string | null;
  href: string;
  preview?: string;
  file?: string;
};

/** Where each run of HomeData.extras goes: 0-15 the side columns (4 a column), 16-21 rows five and six of the locked columns,
    22-29 those rows of the side columns, 30 on the intro pool. */
export const EXTRAS = { perCol: 4, sides: 16, xrSides: 22, wall: 30 } as const;

export type HomeData = {
  hero: HomeFrame[];
  /** ds: the wall in the dark theme. */
  heroDark: HomeFrame[];
  /** ds: the full-screen gallery, in play order. */
  gallery: HomeGalFrame[];
  extras: HomeFrame[];
  commissions: HomeFrame[];
  films: HomeFilm[];
  reply: string | null;
  /** Per session slug: more frames after its main photo, for the Sessions photo on the home. */
  samples: Record<string, string[]>;
};

/* Julian's arranger save (save.json), in order. Key `<slug>/<NN>`. */
/* Julian (2026-12-01): shorter names on the hero wall, so a caption never runs to two lines in a phone's narrowest column.
   The project pages keep the full name. */
export const HERO_SHORT: Record<string, string> = {
  diesel: "DIESEL",
  "liquid-metal-dreams": "LIQUID METAL",
  "retro-reverie-vol-01": "RETRO REVERIE I",
  "retro-reverie-vol-02": "RETRO REVERIE II",
  "steampunk-files-001": "STEAMPUNK FILES",
  "stratus-lookbook-vol-1": "STRATUS LOOKBOOK",
};
export const HERO_KEYS = [
  "threshold/05",
  "i-wanna-be-a-human/01",
  "wired-magazine/01",
  "wrapped-up/02",
  "sago/01",
  "valgur/02",
  "vigil/05",
  "ukiyosunknown/01",
  "nyx/06",
  "oakley-x-nike/01",
  "astral-allure/04",
  "liminal/01",
];
/* ds: the wall in the dark theme. The first five are the mock's, the next four are Julian's picks (2026-11-28),
   the last three are the live wall's. */
export const HERO_KEYS_DARK = [
  "paranoia/03",
  "celestis/03",
  "valgur/01",
  "vigil/05",
  "nyx/06",
  "aera-wraith/01",
  "vendetta/12",
  "stratus-lookbook-vol-1/06",
  "mirage/16",
  "oakley-x-nike/01",
  "astral-allure/04",
  "liminal/01",
];
/* ds: Julian's eleven gallery picks (mock N3), in his order, each with the phone's sideways hold. */
export const GALLERY_KEYS: [key: string, x: number][] = [
  ["noct/06", 50],
  ["kala-x-sharks/08", 50],
  ["noct/03", 44],
  ["redtide/04", 58],
  ["aesc/01", 55],
  ["fauxtopia/06", 18],
  ["ravaged/05", 45],
  ["nova/02", 68],
  ["events/17", 55],
  ["events/16", 50],
  ["diesel/03", 30],
];
export const COMM_KEYS = [
  "cyber1a/01",
  "goodcult/01",
  "gilt/01",
  "jubo/03",
  "paranoia/13",
  "the-den-talkshow/06",
  "iris/03",
  "ukiyosunknown/03",
  "celestis/03",
];
/** Sessions on the home: the two frames after a session's main photo, where they are picked by hand (else its page's first tiles, lib/home/server.ts). */
export const SESSION_SAMPLES: Partial<Record<string, string[]>> = {
  "studio-digitals": ["/work/giselle-studio-digitals/12.jpg", "/work/jenin/01.jpg"],
};
/** The four the home's Commissions row shows, left to right. */
export const COMM_HOME = ["cyber1a/01", "ukiyosunknown/03", "goodcult/01", "jubo/03"];
/* Julian's eight, in his order from Home Picks. The rest are on /portfolio/coverart. */
export const COVER_KEYS = [
  "the-river",
  "in-the-hoodie-on-your-sleeve",
  "the-description",
  "your-way",
  "problem-child",
  "est-modvs-in-rebvs",
  "whole-summer",
  "jahannam",
] as const;
export type CoverKey = (typeof COVER_KEYS)[number];
/* One pressing color per release, taken from its cover by eye from the sampled palette. */
export const COVER_PRESS: Partial<Record<string, string>> = {
  "the-description": "#c9c5bd",
  "the-river": "#5a6b33",
  "problem-child": "#24475a",
  "your-way": "#d2622a",
  "est-modvs-in-rebvs": "#8fb4c6",
  jahannam: "#c8964e",
  "whole-summer": "#b02a2e",
  "in-the-hoodie-on-your-sleeve": "#d4483c",
} satisfies Record<CoverKey, string>;
/* The home's films: the reel plays by default and is not on the list, the other three are the list (Julian 2026-11-26); the rest are on /portfolio/video.
   Matched to content/site.json by title; kind is this screen's label. */
/* Films the site hosts itself (public/films, 1080p, no sound, under the host's 25 MB a file), so they preload.
   Played from /stream/<file>, where the Worker serves byte ranges (lib/edge/films-range.ts): Safari needs them.
   The home plays these; the link still opens the film's page. */
export const FILM_FILES: Record<string, string> = {
  "Director’s Reel": "/stream/directors-reel.mp4",
} satisfies Partial<Record<FilmTitle, string>>;
export const FILM_PICKS = [
  ["Director’s Reel", "Reel"],
  ["Clean", "Music video"],
  ["Ladera Granola", "Commercial"],
  ["The Description", "Music video"],
] as const satisfies readonly (readonly [title: string, kind: string])[];
export type FilmTitle = (typeof FILM_PICKS)[number][0];

/* Per-film dressing on the home. `zoom`: the frame is pushed in from its top left corner, poster and
   preview alike, so the mark burnt into the bottom right corner of the video is cut. `mark`: the client logo, top right.
   `startSec`: the second the home's preview starts at, when it is not the film's own previewAt (picked in the Film start picker artifact). */
export type FilmDress = { zoom?: number; startSec?: number; mark?: { src: string; w: number; h: number; name: string } };
export const FILM_DRESS: Partial<Record<string, FilmDress>> = {
  "Director’s Reel": { startSec: 4 },
  "The Description": { zoom: 1.1, startSec: 34, mark: { src: "/clients/empire.webp", w: 159, h: 160, name: "Empire" } },
} satisfies Partial<Record<FilmTitle, FilmDress>>;

/* ── Book online: the four sessions the home sells, each with its deposit (`lib/leads/deposit-terms.ts`). Model test books on /book. ── */
export type BookRow = {
  /** The live session it books. */
  slug: Extract<SessionSlug, "portraits" | "headshots" | "graduation" | "studio-digitals">;
  name: string;
  len: string;
  /** What /book shows for it: "From $400", or "$250 deposit" where the price is quoted after (`priceLabel`, lib/booking/catalog). */
  price: string;
  /** The deposit that books it. */
  dep: string;
  btn: string;
  /** object-position in the 3:4 frame. */
  pos: string;
};
/** The length checkout books, so the row cannot drift from it. */
const mins = (s: SessionSlug) => `${LENGTH[s]} min`;
export const BOOK_ROWS: BookRow[] = [
  {
    slug: "portraits",
    name: "Portraits",
    len: mins("portraits"),
    price: priceLabel(SESSIONS["portraits"]),
    dep: `$${DEPOSIT.portraits}`,
    btn: "Book portraits",
    pos: "50% 50%",
  },
  {
    slug: "headshots",
    name: "Headshots",
    len: mins("headshots"),
    price: priceLabel(SESSIONS["headshots"]),
    dep: `$${DEPOSIT.headshots}`,
    btn: "Book headshots",
    pos: "50% 40%",
  },
  {
    slug: "graduation",
    name: "Graduation",
    len: mins("graduation"),
    price: priceLabel(SESSIONS["graduation"]),
    dep: `$${DEPOSIT.graduation}`,
    btn: "Book graduation",
    pos: "50% 18%",
  },
  {
    slug: "studio-digitals",
    name: "Studio digitals",
    len: mins("studio-digitals"),
    price: priceLabel(SESSIONS["studio-digitals"]),
    dep: `$${DEPOSIT.digitals}`,
    btn: "Book digitals",
    pos: "50% 50%",
  },
];

/* The Sessions as titles (lib/flags/homesessions.ts): what I want more of. Graduation and weddings are off the home on purpose
   (Julian 2026-12-26) and keep their pages, /book and the footer. A press kit's call is the music one, so I know what it is for.
   The photos are the ones /contact opens on (SESSION_SHOTS, lib/leads/plan-frames.ts), by path: that file is too heavy for this page.
   Digitals leads with Yves here (Julian 2026-12-27). */
export type TitleRow = {
  slug: BookRow["slug"] | "music-photography" | "consultation";
  name: string;
  len: string;
  price: string;
  dep?: string;
  /** Booked as a free call. */
  call?: true;
  /** Its own page. */
  href: string;
  src: string;
  at?: string;
};
const online = (slug: BookRow["slug"], href: string, src: string): TitleRow => {
  const { name, len, price, dep } = BOOK_ROWS.find((r) => r.slug === slug)!;
  return { slug, name, len, price, dep, href, src };
};
export const TITLE_ROWS: TitleRow[] = [
  online("portraits", "/portraits", "/work/gilt/03.jpg"),
  online("headshots", "/headshots", "/work/fun-xyz/01.jpg"),
  online("studio-digitals", "/model-digitals", "/work/yves/02.jpg"),
  {
    slug: "music-photography",
    name: "Artist press kit",
    len: mins("music-photography"),
    price: "Free call",
    call: true,
    href: "/book/music-photography",
    src: "/work/valgur/02.jpg",
  },
  {
    slug: "consultation",
    name: "Consultation",
    len: mins("consultation"),
    price: "Free call",
    call: true,
    href: "/book/consultation",
    src: "/work/channel-orange/01.jpg",
  },
];

/* ── By quote (spec 3.5, SZQ) ── */
export type QuoteOpt = {
  key: "music" | "fashion" | "commercial" | "weddings";
  name: string;
  holds: string[];
  detail: string;
  chips: string[];
  call: string;
  photo: string;
  /** The enquiry type when no chip maps one (CHIP_TYPE). */ type?: string;
  wide?: [src: string, pos?: string][];
};
export const QUOTE_OPTS: QuoteOpt[] = [
  {
    key: "commercial",
    name: "Commercial",
    holds: ["Brand campaigns", "Lookbooks", "Product"],
    detail: "Concept, art direction, shoot, retouch. Usage is in the quote.",
    chips: ["Brand campaign", "Lookbook", "Product"],
    call: "/book/brand-photography",
    photo: "/work/oakley-x-nike/01.jpg",
  },
  {
    key: "music",
    name: "Music",
    holds: ["Cover art", "Artist press kits", "Music videos"],
    detail: "Artwork, press, and video for a release. Concept to final files.",
    chips: ["Cover art", "Artist press kit", "Music video"],
    call: "/book/music-photography",
    photo: "/work/valgur/02.jpg",
  },
  {
    key: "fashion",
    name: "Fashion",
    holds: ["Editorial"],
    detail: "Stories for print and online.",
    chips: [],
    call: "/book/editorial",
    type: "editorial",
    photo: "/work/threshold/05.jpg",
  },
  {
    key: "weddings",
    name: "Weddings",
    holds: ["Full day", "Couples, engagements"],
    detail: "",
    chips: ["Wedding", "Couples", "Engagement"],
    call: "/book/weddings",
    photo: "/work/weddings/02.jpg",
  },
];
/** The enquiry type each chip posts (lib/leads/enquiry.ts SHOOT_TYPES). */
export const CHIP_TYPE: Record<string, (typeof SHOOT_TYPES)[number]> = {
  "Cover art": "coverart",
  "Artist press kit": "presskit",
  "Music video": "video",
  Editorial: "editorial",
  "Brand campaign": "campaign",
  Lookbook: "campaign",
  Product: "campaign",
  Wedding: "session",
  Couples: "session",
  Engagement: "session",
};
/* SZV: the client proof, in order. `wide` is the 2:1 frame for the phone. */

/* ── About (spec 3.9) ── */
/** What I do, as listed on /about and the home's About. */
export const DISCIPLINES = [
  "Editorials",
  "Still photography",
  "Camera operation",
  "Brand imagery",
  "Post-production",
  "Creative direction",
];
/* Julian's own line breaks (2026-12-06): one line each, never rewrapped. */
export const ABOUT_SENTENCE = [
  "I shoot and direct",
  "fashion editorials,",
  "brand campaigns,",
  "and music visuals",
  "based in the Bay Area",
  "available worldwide.",
];
export const ABOUT_FACTS: [string, string][] = [
  ["Since", "2014"],
  ["Work", "Photo / Video"],
];
