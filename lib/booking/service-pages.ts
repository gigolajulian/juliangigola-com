/**
 * The booking pages: one per service, at the root (/headshots,
 * /graduation-photos...), each for San Francisco and San Jose at once.
 *
 * Booking pages, "no vertical pages", San Jose and San Francisco mainly,
 * "I can travel to any of those, LA and NY too", and "I don’t need
 * separate pages for each" city. So a page per service, a deck of screens
 * like the homepage (`app/[service]/page.tsx`), whose title names
 * the two cities he works in and whose "Where" screen names every place
 * he shoots, visibly: a search engine ranks a city it can read on the
 * page, and the structured data says the same thing.
 *
 * Every fact is one the site already states: the prices, inclusions and
 * turnaround come from the session in `content/site.json` (so /admin
 * changes them here too), the process from About, the reply time from
 * `lib/site.ts`. Answers that are general advice (what to wear, when to
 * book) are written as advice, not as policy.
 */

import { RESPONSE_TIME } from "../site";
import { formatPrice, isSession, photosOf, SESSION_TYPES, SESSIONS, type SessionType } from "@/lib/booking/catalog";
import { CONTENT } from "../content";
import { ALL_PROJECTS, LINKABLE, getProject, projectsIn } from "../work/work";
import { COVER_RELEASES } from "../work/cover-art-data";
import { PROJECTS as ARCHIVE } from "../work/work-data";
import type { BookingSlug } from "./slugs";
import { depositWith, DIGITALS_GETS, EDITORIAL_GETS, EXTRA_PRICE, MODEL_TEST_PHOTOS, offersOf } from "@/lib/booking/extras";
import { DEPOSIT } from "@/lib/leads/deposit-terms";
import { RATES } from "@/lib/rates";
import { SETUP_NOTE, TRAVEL_FAR, TRAVEL_FAR_MILES, TRAVEL_MILES, TRAVEL_NEAR, TRAVEL_NEAR_MILES } from "./travel";
import type { Frame } from "@/lib/work/work-types";

/** `link`: words of the answer that are a link on the page (`label` is found in `a`); the answer itself stays plain text. */
export type Faq = { q: string; a: string; link?: { href: string; label: string } };
/** `link`: as on a `Faq`, words of `body` that are a link. */
export type Block = { heading: string; items?: string[]; body?: string; link?: { href: string; label: string } };
export type Tile = { frame: Frame; href: string; caption: string };
/** A place on the Where screen: its name and what working there means. */
export type Place = { name: string; note: string };

export type BookingPage = {
  slug: BookingSlug;
  /** The service in a word, for the rail, the crumb and the cross links. */
  name: string;
  /** `<title>` before the template's " | Julian Gigola", and the meta
      description. Titled for the search; see `lib/og/seo.ts`. */
  title: string;
  description: string;
  h1: string;
  kicker: string;
  lead: string;
  /** "$400" or "On request" for a session, "Quoted per project" for
      a commission; and how soon it comes back. */
  rate: string;
  turnaround?: string;
  /** The schema.org service name and starting price. */
  service: string;
  price: number | null;
  /** The session in `content/site.json` this page books, if it is one. */
  session?: string;
  /** Where the crumb goes back to. */
  back: { href: string; label: string };
  blocks: Block[];
  where: Place[];
  faqs: Faq[];
  /** The photographs: the first is the cover, the rest the work screen. */
  tiles: Tile[];
  gallery: { href: string; label: string };
  /** The frames its work screen shows, where the gallery is too large
      to show whole: chosen, not sampled. */
  picks?: string[];
  /** How many frames the work screen shows (six). */
  n?: number;
  /** Presets for the form on the Book screen.
      `cal`: the event it books ("juliangigola/event-slug"; the slug keys
      `EVENTS` in `lib/booking/rules.ts`), picked on the Book screen in place of the form. */
  book: { type: string; session?: string; title: string; cal?: string; href?: string };
  /** The frame beside the title, kept out of the work screen; without it, the first frame, shown in both. */
  hero?: string;
  /** The h1's words before " in " held on one line (Event photography). */
  h1One?: boolean;
};

/** A page under a booking page, or a city page: the booking page's layout at its own address
    (`app/headshots/[kind]`, `app/music-photography/cover-art`, `app/san-*-photographer`). */
export type GuidePage = Omit<BookingPage, "slug"> & {
  /** Its address without the leading slash: "headshots/teams". */
  slug: string;
  /** The middle step of the crumb, where it has one. */
  parent?: { href: string; name: string };
  /** The cities its structured data serves, where they are not its Where list. */
  area?: string[];
};

/** Every city the pages name, for the structured data's service area. */
export const PLACES = ["San Francisco", "San Jose", "Oakland", "Santa Cruz", "Los Angeles", "New York"];

/* ── bookable events ────────────────────────────────────────────── */

/** The event each session books, by the session's slug in
    `content/site.json`: "juliangigola/event-slug", a stored key, kept as is. The picker on /book reads these. Weddings, music
    and brand have a call, set on their own pages (`book.cal`). */
export const SESSION_EVENTS: Record<string, string> = Object.fromEntries(
  SESSION_TYPES.flatMap((t) => {
    const cal = isSession(t.slug) && SESSIONS[t.slug].cal;
    return cal ? [[t.slug, cal]] : [];
  }),
);

/** A session's event, or nothing where it has none yet. */
export const sessionEvent = (sessionSlug?: string): string | undefined => (sessionSlug && SESSION_EVENTS[sessionSlug]) || undefined;

/* ── shared wording ─────────────────────────────────────────────── */

const session = (slug: string): SessionType => {
  const s = SESSION_TYPES.find((t) => t.slug === slug);
  if (!s) throw new Error(`lib/booking/service-pages.ts: no session "${slug}" in content/site.json.`);
  return s;
};

/** The reply-time promise, where one is made. */
const reply = RESPONSE_TIME ? `I reply ${RESPONSE_TIME}.` : "";

/** How a commission runs: About's four steps, in the same words. */
const PROCESS: Block = {
  heading: "How it runs",
  items: [
    "Brief: references, usage, deliverables, and dates. A deck is welcome but not required.",
    "Treatment: a lighting and location approach, a shot list, and a quote covering crew and licensing.",
    "Shoot: studio or location, Bay Area or traveling.",
    "Delivery: selects for approval, then final retouched files in the crops and color spaces you need.",
  ],
};

/** Where a session is shot. The two cities he works from, the two he
    drives to, and the two he flies to. Weddings and teams, where travel is in the quote. */
const QUOTED_WHERE: Place[] = [
  { name: "San Jose", note: "Studio or location, and across the South Bay and Silicon Valley." },
  { name: "San Francisco", note: "I travel to San Francisco on request. Travel is in the quote." },
  { name: "Oakland", note: "And the East Bay. Say where in the form." },
  { name: "Santa Cruz", note: "And the coast. Say where in the form." },
  { name: "Los Angeles", note: "On request; travel is quoted with the booking." },
  { name: "New York", note: "On request; travel is quoted with the booking." },
];

/** The same places for a priced session, with what travel adds. */
const SESSION_WHERE: Place[] = QUOTED_WHERE.map((p) => {
  const note: Record<string, string> = {
    "San Jose": `Studio or location. Travel is included up to ${TRAVEL_MILES} miles from downtown, and adds $${TRAVEL_NEAR} up to ${TRAVEL_NEAR_MILES} miles.`,
    "San Francisco": `On request. Travel adds $${TRAVEL_FAR}.`,
    Oakland: `And the East Bay. Travel adds $${TRAVEL_FAR}.`,
    "Santa Cruz": `And the coast. Travel adds $${TRAVEL_FAR}.`,
  };
  return note[p.name] ? { ...p, note: note[p.name] } : p;
});

/** The headshot pages' places: the backdrop is sold there. Digitals are in my studio only, and Portraits say it in their questions. */
const HEADSHOT_WHERE: Place[] = SESSION_WHERE.map((p) => (p.name === "San Jose" ? { ...p, note: `${p.note} ${SETUP_NOTE}` } : p));

/** Where a commission is shot: anywhere the work is. */
const COMMISSION_WHERE: Place[] = [
  { name: "San Jose", note: "Studio or location, across Silicon Valley." },
  { name: "San Francisco", note: "Studio or location." },
  { name: "Oakland", note: "And the East Bay." },
  { name: "Santa Cruz", note: "And the coast." },
  { name: "Los Angeles", note: "Travel is quoted with the shoot." },
  { name: "New York", note: "Travel is quoted with the shoot." },
];

/** A session's rate, turnaround and price as the page shows them. */
const sessionFacts = (s: SessionType) => ({
  rate: formatPrice(s.from),
  turnaround: s.turnaround,
  price: s.from,
  session: s.slug,
});

/** A priced answer, or the on-request one. {usd} is its price, "$600". */
const costAnswer = (s: SessionType, priced: string) =>
  s.from === null
    ? `Quoted on request, depending on what you need. Send the details through the booking form. ${reply}`.trim()
    : priced.replace("{usd}", usd(s.from));

const SESSIONS_LINK = { href: "/#sessions", label: "Sessions" };

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
/** How booking works, on every session page and the two city pages. The deposits come from DEPOSIT. */
const BOOK_FAQ: Faq = {
  q: "How do I book?",
  a: `Pick a session and a time on my Book a session page. Portraits, headshots, graduation, and studio digitals book there directly. You choose a time from my calendar and pay a deposit by card through Stripe to hold the date: ${usd(DEPOSIT.portraits)} for portraits, ${usd(DEPOSIT.headshots)} for headshots, ${usd(DEPOSIT.graduation)} for graduation, and ${usd(DEPOSIT.digitals)} for digitals. That is half the price. If you add extras, the deposit is half of the total with them, before any travel. The balance is due after the shoot. The deposit is 90% refundable up to 48 hours before the shoot and 70% up to 24 hours. For weddings, music, fashion, and brand work, book a 15-minute call or send the details through the Inquire form, and I send a quote.`,
  link: { href: "/book", label: "Book a session" },
};
const PORTFOLIO = { href: "/portfolio", label: "Portfolio" };

/* ── the photographs ────────────────────────────────────────────── */

const caption = (name: string) => name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** A one-gallery session's frames, each opening the gallery. */
const framesOf = (slug: string, n = Infinity): Tile[] => {
  const p = getProject(slug);
  if (!p) return [];
  return p.images.slice(0, n).map((frame, i) => ({
    frame,
    href: `/portfolio/${p.slug}`,
    caption: `${caption(p.name)} ${String(i + 1).padStart(2, "0")}`,
  }));
};

/** A discipline's projects, a frame each, each opening its project. */
const coversOf = (category: string, n = Infinity, prefer: string[] = []): Tile[] => {
  const all = projectsIn(category);
  const first = prefer.map((s) => all.find((p) => p.slug === s)).filter((p) => p !== undefined);
  return [...first, ...all.filter((p) => !first.includes(p))].slice(0, n).map((p) => ({
    frame: p.images[0] ?? p.cover,
    href: `/portfolio/${p.slug}`,
    caption: caption(p.name),
  }));
};

/** Chosen frames by address, in the order given, each opening its project. */
export const framesAt = (srcs: string[]): Tile[] =>
  srcs.map((src) => {
    /* A folder can keep its old name after the project's slug changed (giselle-studio-digitals is
       /portfolio/giselle), and a picked frame can be one the set no longer shows (giselle 08, Julian's pick). */
    const dir = src.slice(0, src.lastIndexOf("/") + 1);
    const p = getProject(src.split("/")[2]) ?? LINKABLE.find((x) => x.images.some((f) => f.src.startsWith(dir)));
    const frame = p?.images.find((f) => f.src === src) ?? ARCHIVE.flatMap((x) => x.images).find((f) => f.src === src);
    if (!p || !frame) throw new Error(`lib/booking/service-pages.ts: no frame "${src}" in the work data.`);
    return { frame, href: `/portfolio/${p.slug}`, caption: caption(p.name) };
  });

/** The music videos, by title, from the Motion page's list. */
const MUSIC_VIDEOS = CONTENT.videos.filter((v) => v.section === "music").map((v) => (v.client ? `${v.title} (${v.client})` : v.title));

/* ── the pages ──────────────────────────────────────────────────── */

const grad = session("graduation");
const heads = session("headshots");
const digitals = session("studio-digitals");
const portraits = session("portraits");
const weddings = session("weddings");

/** Cover design alone, in dollars (Julian, 2026-11-26). */
const COVER_DESIGN = 200;

export const BOOKING_PAGES: BookingPage[] = [
  {
    slug: "headshots",
    name: "Headshots",
    title: "Headshot Photographer, San Jose & Bay Area",
    description: `Professional headshots in San Francisco and San Jose: LinkedIn, corporate, actor, and press. Studio lighting, ${photosOf("headshots")}, ready in ${heads.turnaround}.`,
    h1: "Headshots in San Jose & San Francisco",
    kicker: "LinkedIn · Corporate · Actors · Press",
    lead: `Clean, current, and usable everywhere: LinkedIn, press, casting, a company about page. Studio lighting, more than one background, and ${photosOf("headshots")} back in ${heads.turnaround}.`,
    ...sessionFacts(heads),
    service: "Headshot photography",
    back: SESSIONS_LINK,
    blocks: [
      { heading: "What’s included", items: heads.includes },
      {
        heading: "For teams",
        body: "Booking for a company? The team headshots page explains how I set up at your office, how long it takes, and how new hires get matched later.",
        link: { href: "/headshots/teams", label: "The team headshots page" },
      },
      {
        heading: "Who it’s for",
        items: [
          "Founders and teams, from SoMa to Silicon Valley",
          "Actors who need current casting shots",
          "Anyone whose LinkedIn photo is older than their job",
        ],
      },
      {
        heading: "Models",
        body: "Models have their own page, which covers what agencies and casting sites ask for. Studio digitals are a separate session.",
        link: { href: "/headshots/models", label: "their own page" },
      },
      {
        heading: "LinkedIn",
        body: "A profile photo is judged at thumbnail size. LinkedIn headshots covers lighting, crops, and what to wear.",
        link: { href: "/headshots/linkedin", label: "LinkedIn headshots" },
      },
      {
        heading: "Actors",
        body: "A casting shot has to look like you today. Actor headshots come with an 8x10 crop and more than one background.",
        link: { href: "/headshots/actors", label: "Actor headshots" },
      },
    ],
    where: HEADSHOT_WHERE,
    faqs: [
      {
        q: "How much do headshots cost in San Francisco or San Jose?",
        a: costAnswer(
          heads,
          `A headshot session with me is {usd}. It includes studio lighting, more than one background, ${photosOf("headshots")}, and crops for web and print, ready in ${heads.turnaround}. I shoot headshots in my studio in San Jose. Travel to San Francisco adds ${usd(TRAVEL_FAR)}.`,
        ),
      },
      {
        q: "What should I wear for a headshot?",
        a: "What you would wear to work, in solid mid to dark colors. Nothing with logos or fine stripes. Bring a second top for the second background.",
      },
      {
        q: "How fast will I get my headshots?",
        a: `Your ${photosOf("headshots")} are ready in ${heads.turnaround}.`,
      },
      {
        q: "Will the same photo work on LinkedIn and in print?",
        a: "Yes. Every select comes cropped for web and for print, so one picture covers a profile, a press release, and a printed program.",
      },
      {
        q: "Can you photograph a whole team?",
        a: `Yes. Say how many people and roughly when in the booking form, and I quote for the day. ${reply}`.trim(),
      },
      BOOK_FAQ,
    ],
    tiles: framesOf("headshots"),
    gallery: { href: "/portfolio/headshots", label: "The headshots gallery" },
    // Six on the page, men and women in turn (Julian).
    picks: ["04", "01", "06", "03", "05", "02"].map((n) => `/work/headshots/${n}.jpg`),
    book: { type: "session", session: heads.name, title: "Book headshots", cal: "juliangigola/headshots" },
  },
  {
    slug: "graduation-photos",
    name: "Graduation",
    title: "Graduation Photos, San Jose & San Francisco",
    description: `Graduation photos at SJSU, Santa Clara University, SF State, USF, and across the Bay Area. ${formatPrice(grad.from)} for 90 minutes and ${photosOf("graduation")}.`,
    h1: "Graduation photos in San Jose & San Francisco",
    kicker: "SJSU · Santa Clara · SF State · USF · Berkeley",
    lead: "Cap and gown on campus or in the studio, at SJSU and Santa Clara University or anywhere else in the Bay Area. 90 minutes, two outfit changes, and enough coverage for the family frame and the announcement.",
    ...sessionFacts(grad),
    service: "Graduation photography",
    back: SESSIONS_LINK,
    blocks: [
      { heading: "What’s included", items: grad.includes },
      {
        heading: "Where on campus",
        items: [
          "SJSU: Tower Hall, Tower Lawn, and outside King Library.",
          "Santa Clara University: the Mission Church and its gardens, and Palm Drive.",
          "SF State: Malcolm X Plaza and the J. Paul Leonard Library.",
          "USF: St. Ignatius Church and Lone Mountain.",
          "UC Berkeley: Sather Tower and Sather Gate.",
        ],
      },
      {
        heading: "When to book",
        body: "Spring commencement dates go first. Book four to six weeks ahead and shoot a week or two before the ceremony, so the gallery is back in time for the announcements.",
      },
    ],
    where: [
      { name: "San Jose", note: "SJSU, included." },
      { name: "Santa Clara", note: "Santa Clara University, included." },
      { name: "San Francisco", note: `SF State and USF. Travel adds ${usd(TRAVEL_FAR)}.` },
      { name: "Berkeley", note: `UC Berkeley. Travel adds ${usd(TRAVEL_FAR)}.` },
      { name: "Santa Cruz", note: `UC Santa Cruz. Travel adds ${usd(TRAVEL_FAR)}.` },
      {
        name: "Anywhere else",
        note: `Any campus or place that means something to you. Travel is included up to ${TRAVEL_MILES} miles from downtown San Jose, and adds ${usd(TRAVEL_NEAR)} up to ${TRAVEL_NEAR_MILES} miles, like Stanford.`,
      },
    ],
    faqs: [
      {
        q: "How much are graduation photos?",
        a: costAnswer(
          grad,
          `A graduation session with me is {usd}. It includes 90 minutes on campus at SJSU or Santa Clara University, two outfit changes, ${photosOf("graduation")}, and a print release, ready in ${grad.turnaround}. Travel adds ${usd(TRAVEL_NEAR)} at Stanford, and ${usd(TRAVEL_FAR)} at SF State, USF, UC Berkeley, and UC Santa Cruz.`,
        ),
      },
      {
        q: "When should I take my grad photos?",
        a: "A week or two before the ceremony, once the cap, gown, stole, and cords have arrived. Book four to six weeks ahead: spring dates go first.",
      },
      {
        q: "What should I wear under my gown?",
        a: "Something you would want to be photographed in without it, because the gown comes off for at least one look. Solid colors photograph best. Bring the stole, the cords, and anything else you earned.",
      },
      {
        q: "How long until I get the photos?",
        a: `The edited gallery is ready in ${grad.turnaround}, with a print release so you can print anywhere.`,
      },
      {
        q: "Do you photograph other campuses?",
        a: `Yes, anywhere in the Bay Area. SJSU and Santa Clara University are included. Travel adds ${usd(TRAVEL_NEAR)} at Stanford, and ${usd(TRAVEL_FAR)} at SF State, USF, UC Berkeley, and UC Santa Cruz.`,
      },
      {
        q: "Where do you take grad photos at Santa Clara University?",
        a: `At the Mission Church and its gardens, and along Palm Drive. Santa Clara is included like SJSU, with no travel fee: 90 minutes on campus and two outfit changes${grad.from === null ? "" : `, for ${usd(grad.from)}`}. Book four to six weeks ahead for spring.`,
      },
      BOOK_FAQ,
    ],
    tiles: framesOf("graduation"),
    gallery: { href: "/graduation-photos#work", label: "The graduation gallery" },
    book: { type: "session", session: grad.name, title: "Book a graduation session", cal: "juliangigola/graduation" },
  },
  {
    slug: "model-digitals",
    name: "Digitals",
    title: "Model Digitals & Polaroids, San Jose & SF",
    description: `Agency-standard model digitals (polaroids) in San Jose, San Francisco, and the Bay Area: full length, three-quarter, and close, unretouched. ${formatPrice(digitals.from)}.`,
    h1: "Model digitals in San Jose & San Francisco",
    kicker: "Digitals · Polaroids · Agency submissions",
    lead: "Agency-standard digitals: clean light, no retouching, true to how you look. Everything an agency asks for, in one short session.",
    ...sessionFacts(digitals),
    service: "Model digitals",
    back: SESSIONS_LINK,
    blocks: [
      { heading: "What’s included", items: digitals.includes },
      {
        heading: "What to bring",
        items: [
          "Fitted basics in black or a neutral, with no logos or patterns",
          "Minimal makeup or none, hair as you normally wear it",
          "The agency's own list, if they sent one",
        ],
      },
      {
        heading: "Polaroids or digitals?",
        body: "The same thing. Agencies called them polaroids when they were shot on a Polaroid; they are digital now and the name stuck.",
      },
    ],
    where: SESSION_WHERE,
    faqs: [
      {
        q: "What are model digitals?",
        a: "Simple, unretouched photographs that show an agency exactly how you look today: full length, three-quarter, and close, front and profile. Agencies also call them polaroids.",
      },
      {
        q: "How much do model digitals cost?",
        a: costAnswer(
          digitals,
          `A model digitals session with me is {usd}. It includes full-length, three-quarter, and close-up frames, front and profile, unretouched to agency standard, ready in ${digitals.turnaround}. I shoot digitals in my studio in San Jose.`,
        ),
      },
      {
        q: "Are digitals retouched?",
        a: "No. Agencies require them unretouched, so they are delivered as shot, in clean, accurate light.",
      },
      {
        q: "What should I wear for digitals?",
        a: "Fitted black or neutral basics with no logos or patterns, so the photographs show you and not the clothes. Minimal makeup or none.",
      },
      {
        q: "Do you shoot portfolio tests too?",
        a: `Yes. A styled test is a different shoot from digitals. A model test is ${formatPrice(SESSIONS["model-test"].from)}: one hour, one styled look, and ${photosOf("model-test")}. The deposit is ${usd(DEPOSIT["model-test"])}.${digitals.from == null || !offersOf("digitals").includes("modeltest") ? "" : ` You can also add the model test when you book digitals: the digitals first, then the test in the same visit, with ${MODEL_TEST_PHOTOS}. The two together are ${usd(digitals.from + EXTRA_PRICE.modeltest)}, ${usd(RATES.together.off)} less than booked apart, and the deposit is half, ${usd(depositWith("digitals", "modeltest"))}.`}${digitals.from == null || !offersOf("digitals").includes("editorial") ? "" : ` For a fuller book, add Portraits when you book digitals: 90 more minutes, ${EDITORIAL_GETS}. You get ${DIGITALS_GETS}, in the same visit. The two together are ${usd(digitals.from + EXTRA_PRICE.editorial)}, ${usd(RATES.together.off)} less than booked apart, and the deposit is half, ${usd(depositWith("digitals", "editorial"))}.`}`,
      },
      BOOK_FAQ,
    ],
    tiles: coversOf("studio-digitals"),
    gallery: { href: "/portfolio?d=studio-digitals", label: "The digitals gallery" },
    // Only the frames that read as digitals: plain ground, standing or
    // close, no styling. Taneka's and Zoe's sets are posed floor work and
    // stay in the gallery.
    // Mixed so each row shows different people (Julian): the grid fills three across.
    picks: [
      "/work/yves/01.jpg",
      "/work/abril/02.jpg",
      "/work/jenin/03.jpg",
      "/work/mya/06.jpg",
      "/work/yves/02.jpg",
      "/work/giselle-studio-digitals/13.jpg",
      "/work/yves/03.jpg",
      "/work/jenin/05.jpg",
      "/work/yves/04.jpg",
      "/work/yves/05.jpg",
      "/work/yves/06.jpg",
      "/work/abril/03.jpg",
      "/work/mya/05.jpg",
      "/work/yves/07.jpg",
      "/work/yves/08.jpg",
    ],
    n: 15,
    book: { type: "session", session: digitals.name, title: "Book digitals", cal: "juliangigola/digitals" },
  },
  {
    slug: "portraits",
    name: "Portraits",
    title: "Portrait Photographer, San Jose & Bay Area",
    description: `Portrait sessions in San Francisco and San Jose: one person and 90 minutes, in the studio or somewhere that says something about you. Ready in ${portraits.turnaround}.`,
    h1: "Portraits in San Jose & San Francisco",
    kicker: "Studio · Location · Editorial",
    lead: `90 minutes in the studio or on location, with direction, lighting, and ${photosOf("portraits")}.`,
    ...sessionFacts(portraits),
    service: "Portrait photography",
    back: SESSIONS_LINK,
    blocks: [
      { heading: "What’s included", items: portraits.includes },
      {
        heading: "A portrait, not a headshot",
        body: "A headshot is a tool: a face, a clean background, a crop that fits a profile. A portrait is about the person, where they are, and what they do, and it is made to be kept.",
      },
    ],
    where: SESSION_WHERE,
    faqs: [
      {
        q: "How much is a portrait session?",
        a: costAnswer(
          portraits,
          `A portrait session with me is {usd}. It includes 90 minutes in my San Jose studio or on location, two looks, ${photosOf("portraits")}, and crops for web and print, ready in ${portraits.turnaround}. Travel is included up to ${TRAVEL_MILES} miles from downtown San Jose, then adds ${usd(TRAVEL_NEAR)} up to ${TRAVEL_NEAR_MILES} miles and ${usd(TRAVEL_FAR)} up to ${TRAVEL_FAR_MILES}. ${SETUP_NOTE}`,
        ),
      },
      {
        q: "What’s the difference between a portrait and a headshot?",
        a: "A headshot is made to be used: LinkedIn, press, casting. A portrait is made to be kept: it says something about the person, and is usually shot somewhere that does too.",
      },
      {
        q: "Studio or location?",
        a: "Either. A place in San Francisco, San Jose, or anywhere in the Bay Area that means something to you, or the studio, when the light needs to be controlled.",
      },
      {
        q: "What do I get, and when?",
        a: `${photosOf("portraits")}, cropped for web and print, ready in ${portraits.turnaround}.`,
      },
      {
        q: "What do your portraits look like?",
        a: "I light each portrait with a single hard light, so the shadows stay deep and the skin stays warm. I shoot in my San Jose studio or on location anywhere in the Bay Area.",
      },
      BOOK_FAQ,
    ],
    tiles: coversOf("portraits"),
    // Julian's six: faces in frame, from his other sets.
    picks: [
      "/work/sian/01.jpg",
      "/work/gilt/03.jpg",
      "/work/retro-reverie-vol-02/06.jpg",
      "/work/poise/06.jpg",
      "/work/sage/06.jpg",
      "/work/shattered-mercury/04.jpg",
      "/work/channel-orange/05.jpg",
    ],
    gallery: { href: "/portfolio?d=portraits", label: "The portraits" },
    book: { type: "session", session: portraits.name, title: "Book a portrait session", cal: "juliangigola/portraits" },
  },
  {
    slug: "weddings",
    name: "Weddings",
    title: "Editorial Wedding Photographer, Bay Area",
    description:
      "Editorial wedding photography in San Francisco, San Jose, and across the Bay Area: full-day coverage that reads like a magazine. Limited dates.",
    h1: "Editorial weddings in San Jose & San Francisco",
    kicker: "Full day · Editorial · Limited dates",
    lead: weddings.blurb,
    ...sessionFacts(weddings),
    service: "Wedding photography",
    back: SESSIONS_LINK,
    blocks: [
      { heading: "What’s included", items: weddings.includes },
      {
        heading: "Shot like an editorial",
        body: "The day photographed the way a magazine would run it: the people, the place, and the light, told as one story.",
      },
      {
        heading: "Limited dates",
        body: "A few weddings a year, so each one gets the time it needs. Send your date in the form as soon as you have it.",
      },
    ],
    // Weddings are on location only, so no "studio" here.
    where: QUOTED_WHERE.map((p) =>
      p.name === "San Francisco"
        ? { ...p, note: "Ceremony and reception, on location anywhere in the Bay Area." }
        : p.name === "San Jose"
          ? { ...p, note: "And across the South Bay and Silicon Valley." }
          : p,
    ),
    faqs: [
      {
        q: "How much does a wedding photographer cost in San Francisco or San Jose?",
        // Weddings have no price, so the answer is its own (costAnswer would read "Quoted on request").
        a: `I quote each wedding on its own, because the price depends on the hours of coverage, how many places I shoot, a second shooter, and travel. Full-day coverage includes an edited gallery and a print release, ready in ${weddings.turnaround}. Send me your date below and I'll send a quote.`,
      },
      {
        q: "How far ahead should we book?",
        a: "As soon as you have a date. There are only a few each year, and spring and fall Saturdays go first.",
      },
      {
        q: "Is a second shooter available?",
        a: "Yes, for a larger wedding or when two places need covering at once. Say so in the form.",
      },
      {
        q: "When will we get the photos?",
        a: `The edited gallery is ready in ${weddings.turnaround}, with a print release so you can print anywhere.`,
      },
      {
        q: "Do you travel for weddings?",
        a: "Anywhere in the Bay Area, and to Los Angeles, New York, and beyond. Travel is quoted with the booking.",
      },
      BOOK_FAQ,
    ],
    tiles: framesOf("weddings"),
    gallery: { href: "/portfolio/weddings", label: "The weddings gallery" },
    picks: [
      // Only frames still in the gallery after the /admin trim.
      "/work/weddings/02.jpg",
      "/work/weddings/03.jpg",
      "/work/weddings/07.jpg",
      "/work/weddings/29.jpg",
      "/work/weddings/13.jpg",
      "/work/weddings/14.jpg",
    ],
    book: { type: "session", session: weddings.name, title: "Book your wedding", cal: "juliangigola/wedding-call" },
  },
  {
    slug: "music-photography",
    name: "Music",
    title: "Musician Photos & Music Videos, Bay Area",
    description:
      "Press photos, single and album cover art, and music videos for artists and bands in San Francisco, San Jose, and Oakland, shot and art-directed by me.",
    h1: "Press photos, cover art & music videos",
    kicker: "Artists · Bands · Labels",
    lead: "Press photos, single and album covers, and music videos for artists in San Francisco, San Jose, and across the Bay Area, planned together, so a release shares one look, from the press shot to the video.",
    rate: "Quoted per project",
    price: null,
    service: "Music photography and music videos",
    back: PORTFOLIO,
    blocks: [
      {
        heading: "What you can book",
        items: [
          "Press photos: portraits for the EPK, the bio, and the press release",
          "Cover art: the photograph and the art direction for a single or an album",
          "Music videos: directed and shot",
        ],
      },
      {
        heading: "Cover art only",
        body: `If you only need the cover, cover design is $${COVER_DESIGN} and the cover art page explains how it works.`,
        link: { href: "/music-photography/cover-art", label: "the cover art page" },
      },
      PROCESS,
      ...(MUSIC_VIDEOS.length ? [{ heading: "Music videos", items: MUSIC_VIDEOS.slice(0, 4) }] : []),
    ],
    where: COMMISSION_WHERE,
    faqs: [
      {
        q: "How much do press photos cost?",
        a: `Quoted per project. Say what the release is, when it is out, and what it needs, and I send a quote with a treatment. ${reply}`.trim(),
      },
      {
        q: "What photos do I need for an EPK?",
        a: "A few portraits in both landscape and portrait orientation, at least one with room for a headline and a square crop for streaming profiles. All from one look, so the press reads as one artist.",
      },
      {
        q: "Can the press shoot and the cover art be one shoot?",
        a: "Yes, and it usually should be. Planned together, the cover and the press photographs come from the same look and the same day.",
      },
      {
        q: "What size does cover art need to be?",
        a: "Square, and at least 3000 by 3000 pixels, which is what Apple Music asks for and covers every other platform.",
      },
      {
        q: "Do you direct music videos?",
        a: "Yes. The Motion page has the music videos, directed and shot for artists in the Bay Area.",
        link: { href: "/portfolio/video", label: "The Motion page" },
      },
      {
        q: "Do you shoot in Los Angeles or New York?",
        a: "Yes. Travel is quoted with the shoot; say where and when in the form.",
      },
    ],
    tiles: coversOf("artist-presskit"),
    gallery: { href: "/portfolio?d=artist-presskit", label: "Artist press kits" },
    book: { type: "music", title: "Plan a release", cal: "juliangigola/music-call" },
  },
  {
    slug: "fashion-photography",
    name: "Fashion",
    title: "Fashion Editorials & Lookbooks, Bay Area",
    description:
      "Fashion editorials, lookbooks, and campaign images for designers, stylists, and magazines in San Francisco, San Jose, and Oakland, shot and art-directed by me.",
    h1: "Fashion editorials & lookbooks",
    kicker: "Designers · Stylists · Magazines",
    lead: "Editorials, lookbooks, and campaign images for designers, stylists, and magazines in San Francisco, San Jose, and across the Bay Area. I shoot and art-direct, so the light, the set, and the clothes read as one story.",
    rate: "Quoted per project",
    price: null,
    service: "Fashion and editorial photography",
    back: PORTFOLIO,
    blocks: [
      {
        heading: "What you can book",
        items: [
          "Editorials: a story for print or online, from the concept to the retouch",
          "Lookbooks: a collection shot in studio or on location",
          "Campaign images: the lead frames for a launch",
        ],
      },
      PROCESS,
    ],
    where: COMMISSION_WHERE,
    faqs: [
      {
        q: "How much does a fashion photographer cost in San Jose or San Francisco?",
        a: `I quote each shoot on its own. The price depends on the number of looks, where the images run, and who is on the team. The quote covers the shoot, retouching, crew, and usage, and comes with a treatment after you send the brief. Shoots outside San Jose add a travel fee. ${reply}`.trim(),
      },
      {
        q: "Who brings the styling and the team?",
        a: "Say who is already on the shoot in the brief. The treatment has the approach and the shot list, and the quote covers crew and licensing.",
      },
      {
        q: "How do the images come back?",
        a: "Selects for approval first, then the final retouched files in the crops and color spaces you need. Put the deadline in the brief with the dates.",
      },
      {
        q: "How is usage licensed?",
        a: "Usage is part of the quote: where the images run, for how long, and in which territories. Say what you need in the brief.",
      },
    ],
    // Julian's six, in his order; the first is the frame beside the title.
    tiles: framesAt([
      "/work/i-wanna-be-a-human/02.jpg",
      "/work/i-wanna-be-a-human/09.jpg",
      "/work/aegis/04.jpg",
      "/work/poise/09.jpg",
      "/work/stratus-lookbook-vol-1/03.jpg",
      "/work/ukiyosunknown/01.jpg",
    ]),
    gallery: { href: "/portfolio?d=editorial", label: "Editorials & lookbooks" },
    book: { type: "editorial", title: "Plan a shoot", cal: "juliangigola/editorial" },
  },
  {
    slug: "brand-photography",
    name: "Brands",
    title: "Brand & Campaign Photographer, SF & San Jose",
    description:
      "Campaign photography for consumer and tech brands in San Francisco, San Jose, and Silicon Valley: concept, art direction, and shoot. Quoted per project.",
    h1: "Brand & campaign photography",
    kicker: "Consumer · Tech · Fashion",
    lead: "Campaign imagery for consumer and technology brands in San Francisco, San Jose, and Silicon Valley, from concept and art direction to shoot and retouch.",
    rate: "Quoted per project",
    price: null,
    service: "Brand campaign photography",
    back: PORTFOLIO,
    blocks: [
      {
        heading: "Send a brief",
        body: "If you would rather write than book a call, send me the campaign, the timeline, and the budget through the brand campaign inquiry.",
        link: { href: "/brand-inquiry", label: "the brand campaign inquiry" },
      },
      PROCESS,
      {
        // About's list, in its order.
        heading: "Services",
        items: ["Creative direction", "Art direction", "Photography", "Camera operation", "Producing", "Post-production"],
      },
    ],
    where: COMMISSION_WHERE,
    faqs: [
      {
        q: "What does a campaign shoot cost?",
        a: `Quoted per project, because where the images run matters as much as the day itself. Send the brief through the booking form and I send a quote with a treatment. ${reply}`.trim(),
      },
      {
        q: "How is usage licensed?",
        a: "Usage is part of the quote: where the images run, for how long, and in which territories. Say what you need in the brief.",
      },
      {
        q: "Can you shoot stills and video on the same day?",
        a: "Yes. Stills and motion from one shoot, planned together in the treatment.",
      },
      {
        q: "Do you travel for shoots?",
        a: "Yes: across the Bay Area, and to Los Angeles, New York, and beyond. Travel is quoted with the shoot.",
      },
      {
        q: "What should a brief include?",
        a: "References, usage, deliverables, and dates. A deck is welcome but not required.",
      },
      {
        q: "Do you shoot editorial-style campaigns for brands?",
        a: "Yes. I light and direct brand work the way I shoot editorials: one hard light, real shadow, and one idea per frame. The Brand Campaigns set in my portfolio shows it, including Goodcult, Jubo, Sago, and Ukiyosunknown.",
      },
    ],
    tiles: coversOf("campaigns", Infinity, ["paradox", "ukiyosunknown", "sago", "goodcult", "sols", "jubo", "hua"]),
    gallery: { href: "/brand-campaigns", label: "The campaigns" },
    book: { type: "campaign", title: "Brief a campaign", cal: "juliangigola/campaign" },
  },
  {
    slug: "event-photography",
    name: "Events",
    title: "Event Photographer, San Jose & San Francisco",
    description:
      "Event photography in San Francisco and San Jose. I shoot concerts, club nights, launches, and brand events in the light the room has. Quoted on request.",
    h1: "Event photography in San Jose & San Francisco",
    h1One: true,
    kicker: "Concerts · Club nights · Launches",
    lead: "I photograph concerts, club nights, DJ sets, and brand launches, mostly in dark rooms. I move between the stage and the crowd, so the gallery shows the artist and the whole night around them.",
    rate: "On request",
    turnaround: "2 days",
    price: null,
    service: "Event photography",
    back: PORTFOLIO,
    blocks: [
      {
        heading: "What I shoot",
        items: [
          "Concerts and live sets, with the artist on stage and the crowd in front of them",
          "Club nights and DJ sets, where I shoot the booth, the lights, and the people on the floor",
          "Launches and brand events, where I shoot the space, the guests, and the product",
        ],
      },
      {
        heading: "How it runs",
        items: [
          "Before the night, you send me the date, the set times, who is playing, and what the photos are for.",
          "On the night, I shoot the stage, the booth, and the room in whatever light is there.",
          "Afterwards you get an edited gallery in 2 days, and I can send a few selects the next morning for your posts.",
        ],
      },
    ],
    where: [
      { name: "San Jose", note: "And across the South Bay and Silicon Valley." },
      { name: "San Francisco", note: "Clubs, venues, and private events." },
      { name: "Oakland", note: "And the East Bay." },
      { name: "Santa Cruz", note: "And the coast." },
      { name: "Los Angeles", note: "Travel is quoted with the event." },
      { name: "New York", note: "Travel is quoted with the event." },
    ],
    faqs: [
      {
        q: "How much does an event photographer cost in San Francisco or San Jose?",
        a: "It’s quoted on request and depends on what you need. Send me the date, the venue, and the set times through the form and I’ll come back with a quote.",
      },
      {
        q: "How soon do I get the photos?",
        a: "The edited gallery is ready in 2 days. If you need something for the next day's posts, I send a few selects first.",
      },
      {
        q: "Do you shoot with flash?",
        a: "I can do both. When the room is lit well, I keep its light so the photos look the way the night felt. When it is too dark, or you want a sharper and brighter look, I use flash.",
      },
      {
        q: "Can you shoot video at the same event?",
        a: "Yes. I can shoot photos and video at the same event and plan them together, so just mention it in the brief.",
      },
      {
        q: "Can the venue, the promoter, and the artist all use the photos?",
        a: "Usage is part of the quote, so tell me in the brief who needs the photos and where they will be posted.",
      },
      {
        q: "Do you cover events outside the Bay Area?",
        a: "Yes, I shoot in Los Angeles, New York, and further out. Travel is quoted along with the event.",
      },
    ],
    // Julian's mock: 12 beside the title, then two a column, [05 01] [07 08] [03 15].
    tiles: framesAt(["12", "05", "07", "03", "01", "08", "15"].map((n) => `/work/events/${n}.jpg`)),
    hero: "/work/events/12.jpg",
    gallery: { href: "/portfolio/events", label: "Event coverage" },
    book: { type: "event", title: "Inquire" },
  },
];

/* ── pages under a booking page, and the city pages ───────────────── */

const work = (slug: string, ns: string[]) => ns.map((n) => `/work/${slug}/${n}.jpg`);
/** The lowest session price, for the city pages. */
const lowest = Math.min(...SESSION_TYPES.flatMap((s) => (s.from === null ? [] : [s.from])));
const HEADSHOTS = { href: "/headshots", name: "Headshots" };

export const GUIDE_PAGES: GuidePage[] = [
  {
    slug: "headshots/teams",
    name: "Team headshots",
    parent: HEADSHOTS,
    title: "Team Headshots for Companies, San Jose & SF",
    description:
      "Team headshots in San Francisco and San Jose, at your office or in my studio. One light and one background for the whole team. Quoted on request.",
    h1: "Team headshots in San Jose & San Francisco",
    kicker: "",
    lead: "I photograph whole teams, either at your office or in my studio in San Jose. Everyone sits in front of the same light and the same background, so the team page on your site looks like one company. When someone new joins later, I set up the same way and their headshot matches the rest.",
    rate: "On request",
    price: null,
    service: "Team headshot photography",
    back: { href: "/headshots", label: "Headshots" },
    blocks: [],
    where: QUOTED_WHERE,
    faqs: [
      {
        q: "How much do team headshots cost?",
        a: "Team headshots are quoted on request, because the price depends on how many people there are and where the shoot is. Tell me the head count and a rough date in the form and I’ll send a quote.",
      },
      {
        q: "How much space do you need at the office?",
        a: "A conference room or a quiet corner is enough. I bring the light, the backdrop, and everything else, and each person sits for about 15 minutes.",
      },
      {
        q: "What should people wear?",
        a: "Whatever they’d wear to an important meeting. Solid colors photograph better than busy patterns, and I’m happy to look at a few options before the shoot.",
      },
      {
        q: "Some of our team is remote. Can they match?",
        a: "Yes. They can book a session in my studio, and I’ll use the same setup so their photo sits next to everyone else's without standing out.",
      },
    ],
    /* FUN.XYZ, a team shot at their office on one setup. The project is hidden in /admin, so the
       frames are shown here with no link to it and no name. */
    tiles: work("fun-xyz", ["01", "02", "03", "04", "08", "11"]).map((src) => {
      const frame = ALL_PROJECTS.find((x) => x.slug === "fun-xyz")?.images.find((f) => f.src === src);
      if (!frame) throw new Error(`lib/booking/service-pages.ts: no frame "${src}" in the work data.`);
      return { frame, href: "/headshots/teams#work", caption: "Team headshots" };
    }),
    hero: "/work/fun-xyz/01.jpg",
    gallery: { href: "#work", label: "Team headshots" },
    book: { type: "session", session: heads.name, title: "Inquire", href: "/contact/form" },
  },
  {
    slug: "headshots/models",
    name: "Model headshots",
    parent: HEADSHOTS,
    title: "Model Headshots, San Jose & San Francisco",
    description:
      "Model headshots in San Francisco and San Jose: a clean look and a moodier one in one session, with selects ready for your agency the same week.",
    h1: "Model headshots in San Jose & San Francisco",
    kicker: "",
    lead: "A model headshot shows an agency or a client what you look like right now. I keep the light simple and the retouching light, so your skin and your face stay yours. I shoot a clean look and a moodier one in the same session, and you can send the selects to your agency the same week. Actors who need casting headshots book the same session.",
    ...sessionFacts(heads),
    service: "Model headshot photography",
    back: { href: "/headshots", label: "Headshots" },
    blocks: [],
    where: HEADSHOT_WHERE,
    faqs: [
      {
        q: "How many looks do I get?",
        a: "Two as standard: a clean, bright look and a moodier one. If you need more, tell me when you book and I’ll plan the time for it.",
      },
      {
        q: "What should I wear?",
        a: "Simple tops in solid colors that you feel good in. Bring a couple of options for each look and I’ll help you pick on the day.",
      },
      {
        q: "How is this different from model digitals?",
        a: "Digitals are the plain, unretouched snaps agencies ask for. Headshots are lit for a look and lightly retouched, for your book and your profiles.",
        link: { href: "/model-digitals", label: "Digitals" },
      },
      {
        q: "Will the photos work for agencies and casting sites?",
        a: "Yes. I deliver each select at full size and cropped for the common casting sites, including an 8x10 crop for print.",
      },
      {
        q: "How often should I update my headshots?",
        a: "Whenever your hair or your look changes in a way an agency would notice. For most models that’s every year or so.",
      },
    ],
    // Julian's order: mostly floor work, no chair shots, none of the /model-digitals picks.
    tiles: framesAt([
      "/work/zoe/19.jpg",
      "/work/taneka/09.jpg",
      "/work/giselle-studio-digitals/09.jpg",
      "/work/zoe/07.jpg",
      "/work/giselle-studio-digitals/08.jpg",
      "/work/taneka/07.jpg",
      "/work/zoe/16.jpg",
      "/work/mya/07.jpg",
    ]),
    hero: "/work/zoe/19.jpg",
    n: 7,
    gallery: { href: "/model-digitals", label: "Model headshots" },
    book: { type: "session", session: heads.name, title: "Book a session", cal: "juliangigola/headshots" },
  },
  {
    slug: "headshots/linkedin",
    name: "LinkedIn headshots",
    parent: HEADSHOTS,
    title: "LinkedIn Headshots, San Jose & San Francisco",
    description: `LinkedIn headshots in San Jose and San Francisco: studio lighting and ${photosOf("headshots")} cropped for your profile, ready in ${heads.turnaround}.`,
    h1: "LinkedIn headshots in San Jose & San Francisco",
    kicker: "",
    lead: "A LinkedIn photo is seen small, so it has to read at the size of a thumbnail. I light your face with a simple studio setup, shoot more than one background, and retouch the selects lightly so you still look like you. Every select comes cropped for your profile and for print.",
    ...sessionFacts(heads),
    service: "LinkedIn headshot photography",
    back: { href: "/headshots", label: "Headshots" },
    blocks: [],
    where: HEADSHOT_WHERE,
    faqs: [
      {
        q: "How much does a LinkedIn headshot cost?",
        a: costAnswer(
          heads,
          `A headshot session with me is {usd}. It includes studio lighting, more than one background, ${photosOf("headshots")}, and crops for web and print, ready in ${heads.turnaround}.`,
        ),
      },
      {
        q: "What should I wear for a LinkedIn photo?",
        a: "What you would wear to work, in solid mid to dark colors. Nothing with logos or fine stripes. Bring a second top for the second background.",
      },
      {
        q: "Will the photo work as a profile picture?",
        a: "Yes. Every select comes cropped for web and for print, so the same picture covers your profile, your company page, and a printed program.",
      },
      {
        q: "How fast will I get my photos?",
        a: `Your ${photosOf("headshots")} are ready in ${heads.turnaround}.`,
      },
      BOOK_FAQ,
    ],
    tiles: framesAt(["04", "01", "06", "03", "05", "02"].map((n) => `/work/headshots/${n}.jpg`)),
    hero: "/work/headshots/04.jpg",
    gallery: { href: "/portfolio/headshots", label: "The headshots gallery" },
    book: { type: "session", session: heads.name, title: "Book headshots", cal: "juliangigola/headshots" },
  },
  {
    slug: "headshots/actors",
    name: "Actor headshots",
    parent: HEADSHOTS,
    title: "Actor Headshots, San Jose & San Francisco",
    description: `Actor headshots in San Jose and San Francisco: casting shots in studio light, ${photosOf("headshots")} with an 8x10 crop, ready in ${heads.turnaround}.`,
    h1: "Actor headshots in San Jose & San Francisco",
    kicker: "",
    lead: "A casting headshot has to look like you walking into the room today. I keep the light simple and the retouching light, and I shoot more than one background so you have a choice for each submission. Every select comes at full size and with an 8x10 crop for print.",
    ...sessionFacts(heads),
    service: "Actor headshot photography",
    back: { href: "/headshots", label: "Headshots" },
    blocks: [],
    where: HEADSHOT_WHERE,
    faqs: [
      {
        q: "How much do actor headshots cost?",
        a: costAnswer(
          heads,
          `A headshot session with me is {usd}. It includes studio lighting, more than one background, ${photosOf("headshots")}, and crops for web and print, ready in ${heads.turnaround}.`,
        ),
      },
      {
        q: "What should I wear?",
        a: "Simple tops in solid colors that you feel good in. Bring a couple of options for each background and I’ll help you pick on the day.",
      },
      {
        q: "Will the photos work for casting sites?",
        a: "Yes. I deliver each select at full size and cropped for the common casting sites, including an 8x10 crop for print.",
      },
      {
        q: "How often should I update my headshots?",
        a: "Whenever your hair or your look changes in a way a casting director would notice. For most actors that’s every year or so.",
      },
      BOOK_FAQ,
    ],
    tiles: framesAt(["03", "05", "02", "04", "01", "06"].map((n) => `/work/headshots/${n}.jpg`)),
    hero: "/work/headshots/03.jpg",
    gallery: { href: "/portfolio/headshots", label: "The headshots gallery" },
    book: { type: "session", session: heads.name, title: "Book headshots", cal: "juliangigola/headshots" },
  },
  {
    slug: "music-photography/cover-art",
    name: "Cover art",
    parent: { href: "/music-photography", name: "Music" },
    title: "Cover Art Photographer, SF Bay Area",
    description: `Single and album cover art, designed and art-directed in the Bay Area. Square at 3000 pixels or larger, ready for every platform. Cover design $${COVER_DESIGN}.`,
    h1: "Single & album cover art",
    kicker: "",
    lead: `I design covers for singles and albums and handle the art direction from start to finish. You get the front, the back, and crops for your socials and streaming profile, all square at 3000 pixels or larger so every platform takes them. I’ve made ${COVER_RELEASES.length} covers so far, for artists like BANX, Nameera, and Sammy Shiblaq.`,
    rate: `Cover design $${COVER_DESIGN}`,
    price: COVER_DESIGN,
    service: "Cover art design",
    back: { href: "/music-photography", label: "Music" },
    blocks: [],
    where: COMMISSION_WHERE,
    faqs: [
      {
        q: "How much does cover art cost?",
        a: `Cover design is $${COVER_DESIGN}. If you want a photo made just for the cover, the shoot is extra and I quote it with the release. If you’re booking an artist press kit, the cover is already part of it.`,
      },
      {
        q: "What size do you deliver?",
        a: "Square and at least 3000 by 3000 pixels, which is what Apple Music asks for and what every other platform accepts.",
      },
      {
        q: "Do you do the type and layout?",
        a: "Yes. The title, the artist name, and the layout are part of the design, so the cover arrives ready to upload.",
      },
      {
        q: "How far ahead of the release should I book?",
        a: "Book 6 weeks or more before your release date, since distributors often want the artwork a few weeks before the song goes live.",
      },
    ],
    // The fronts, in /portfolio/coverart's order.
    tiles: COVER_RELEASES.map((r) => {
      const { src, width, height, color, alt } = r.frames[0];
      return { frame: { src, width, height, color, alt }, href: "/portfolio/coverart", caption: r.title };
    }),
    n: 12,
    gallery: { href: "/portfolio/coverart", label: "Cover art" },
    book: { type: "coverart", title: "Inquire", href: `/contact/form?${new URLSearchParams({ type: "coverart", ref: "Cover art" })}` },
  },
  {
    slug: "san-francisco-photographer",
    name: "San Francisco",
    area: ["San Francisco"],
    title: "San Francisco Photographer, Portraits, Headshots",
    description:
      "Photographer in San Francisco for portraits, headshots, and events, at City Hall, the Embarcadero, the Financial District, the Bay Bridge, and Twin Peaks.",
    h1: "Photographer in San Francisco",
    kicker: "",
    lead: "I shoot in San Francisco often. These are the spots I go back to, each with a frame I made there: City Hall, the stairs at Embarcadero station, the steam vents in the Financial District, the sidewalks downtown, the Bay Bridge at night, and Twin Peaks under Sutro Tower. To plan a shoot in the city, pick a session below.",
    rate: `From ${formatPrice(lowest)}`,
    price: lowest,
    service: "Photography in San Francisco",
    back: { href: "/", label: "Home" },
    blocks: [],
    where: [
      "City Hall",
      "The stairs at Embarcadero station",
      "The steam vents in the Financial District",
      "The sidewalks downtown",
      "The Bay Bridge at night",
      "Twin Peaks under Sutro Tower",
    ].map((name) => ({ name, note: "" })),
    faqs: [
      {
        q: "Do you charge extra to shoot in San Francisco?",
        a: `Yes. My studio is in San Jose, so a session in San Francisco adds ${usd(TRAVEL_FAR)} for travel. For weddings and commissions, travel is in the quote.`,
      },
      BOOK_FAQ,
    ],
    // Julian's city tags.
    tiles: framesAt([
      ...work("urban-reverie", ["01", "02", "03", "04", "05", "06"]),
      ...work("wired-magazine", ["01", "02", "03", "04", "05", "06"]),
      ...work("places", ["02", "04", "06", "07", "10", "13", "14", "18"]),
      "/work/weddings/01.jpg",
    ]),
    hero: "/work/urban-reverie/01.jpg",
    n: 20,
    gallery: { href: "/portfolio/places", label: "Shot in San Francisco" },
    book: { type: "session", title: "Book a session", href: "/book" },
  },
  {
    slug: "san-jose-photographer",
    name: "San Jose",
    area: ["San Jose"],
    title: "San Jose Photographer, Portraits, Headshots",
    description:
      "Photographer in San Jose with a studio in the city: portraits, headshots, editorial and brand work, and travel to San Francisco, Oakland, and Santa Cruz.",
    h1: "San Jose Photographer",
    kicker: "",
    lead: "I’m Julian Gigola. My studio is in San Jose, and most of my sessions happen there: portraits, headshots, graduation photos, and studio digitals. I also shoot weddings, fashion editorials, brand campaigns, and music. I cover the South Bay, including SJSU and Santa Clara University, and travel to San Francisco, Oakland, and Santa Cruz for shoots farther out.",
    rate: `From ${formatPrice(lowest)}`,
    price: lowest,
    service: "Photography in San Jose",
    back: { href: "/", label: "Home" },
    blocks: [
      {
        heading: "Sessions and prices",
        items: [
          `Portraits: ${formatPrice(portraits.from).toLowerCase()} for 90 minutes and two looks`,
          `Headshots: ${formatPrice(heads.from).toLowerCase()}, ready in ${heads.turnaround}`,
          `Graduation: ${formatPrice(grad.from).toLowerCase()} for 90 minutes, SJSU and Santa Clara University included`,
          `Studio digitals: ${formatPrice(digitals.from).toLowerCase()}, ready in ${digitals.turnaround}`,
          "Weddings: quoted per wedding",
          "Editorial, brand, music, and event work: quoted per project",
        ],
      },
      {
        heading: "How to book",
        body: "Pick a session and a time on my Book a session page, then pay the deposit by card to hold the date. The balance is due after the shoot. I send the studio address when I confirm with you after you book. For weddings and commissions, book a 15-minute call or send the details through the Inquire form.",
        link: { href: "/book", label: "Book a session" },
      },
    ],
    where: [
      { name: "San Jose", note: "My studio. I send the address when I confirm with you after you book." },
      { name: "San Francisco", note: `On request. Travel adds ${usd(TRAVEL_FAR)}.` },
      { name: "Oakland", note: `Travel adds ${usd(TRAVEL_FAR)}.` },
      { name: "Santa Cruz", note: `Travel adds ${usd(TRAVEL_FAR)}.` },
    ],
    faqs: [
      { q: "Where is your studio?", a: "In San Jose. I send the address when I confirm with you after you book." },
      {
        q: "Can we shoot somewhere other than the studio?",
        a: `Yes. Tell me the place in the form, or ask and I’ll suggest one that fits the look you want. Travel is included up to ${TRAVEL_MILES} miles from downtown San Jose, then adds ${usd(TRAVEL_NEAR)} up to ${TRAVEL_NEAR_MILES} miles and ${usd(TRAVEL_FAR)} up to ${TRAVEL_FAR_MILES}. ${SETUP_NOTE}`,
      },
      BOOK_FAQ,
    ],
    // Julian's city tags; the SJSU frames stay on the graduation page.
    tiles: framesAt(work("places", ["01", "05", "08", "09", "11"])),
    hero: "/work/places/01.jpg",
    gallery: { href: "/portfolio/places", label: "Shot in San Jose" },
    book: { type: "session", title: "Book a session", href: "/book" },
  },
];

export const guidePage = (slug: string) => GUIDE_PAGES.find((p) => p.slug === slug);
/** The city pages, by the city a Where row names. */
export const CITY_PAGES: Record<string, string> = { "San Francisco": "/san-francisco-photographer", "San Jose": "/san-jose-photographer" };

export const bookingPage = (slug: string) => BOOKING_PAGES.find((p) => p.slug === slug);
export const bookingHref = (p: BookingPage) => `/${p.slug}`;
/** The page that books a session in `content/site.json`, if there is one. */
export const pageForSession = (sessionSlug: string) => BOOKING_PAGES.find((p) => p.session === sessionSlug);

/* ── the homepage booking menu (`?bookhere`) ──────────────────────── */

/** A way to book on the homepage's Sessions screen: a time from a
    calendar, or for a commission a call or the form. */
export type MenuItem = {
  slug: string;
  name: string;
  blurb: string;
  group: "time" | "commission";
  /** Its own page, for "More on". */
  page?: string;
  /** Its event: a session's time, or a commission's call. */
  cal?: string;
  /** The form's presets, for a commission's "Send details". */
  form?: { type: string; session?: string; ref?: string };
};

const callOf = (slug: BookingSlug, name: string, blurb: string): MenuItem => {
  const p = BOOKING_PAGES.find((x) => x.slug === slug)!;
  return {
    slug,
    name,
    blurb,
    group: "commission",
    page: bookingHref(p),
    cal: p.book.cal,
    form: { type: p.book.type, session: p.book.session },
  };
};

export const BOOK_MENU: MenuItem[] = [
  ...SESSION_TYPES.flatMap((s): MenuItem[] => {
    const cal = sessionEvent(s.slug);
    const page = pageForSession(s.slug);
    return cal ? [{ slug: s.slug, name: s.name, blurb: s.blurb, group: "time", cal, page: page && bookingHref(page) }] : [];
  }),
  callOf("weddings", "Weddings", session("weddings").blurb),
  callOf(
    "music-photography",
    "Music & artists",
    "Press photos, cover art, and music videos for a release, planned together so the whole release shares one look.",
  ),
  callOf("fashion-photography", "Fashion & Editorial", "Editorials, lookbooks, and campaign images, shot and art-directed as one story."),
  callOf("brand-photography", "Brand campaigns", "Campaign imagery, from concept and art direction to shoot and retouch."),
  // ponytail: no call yet; add `cal: "juliangigola/event-call"` once the event exists in `EVENTS` (`lib/booking/rules.ts`).
  {
    slug: "events",
    name: "Event coverage",
    blurb: "Launches, brand events, concerts, and parties, shot as they happen.",
    group: "commission",
    page: "/event-photography",
    form: { type: "event" },
  },
];
