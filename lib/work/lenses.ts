import FILING from "./lenses.json";

/* The Wall's lenses and their rooms (slice 1, mock "Portfolio lens wall", approved 2026-12-19). A room is one or more
   categories; each category sits in exactly one room. lenses.json files each project under one lens, plus an optional
   second lens it also shows in (dimmed, after the lens's own). */
export type LensKey = "all" | "editorial" | "brands" | "artists" | "people" | "art";
export type Room = { k: string; name: string; cats: string[]; gallery?: boolean };
export type Lens = { k: LensKey; name: string; cta?: { label: string; href: string } };

export const LENSES: Lens[] = [
  { k: "all", name: "All" },
  { k: "editorial", name: "Editorial" },
  { k: "brands", name: "Brands", cta: { label: "Inquire about a campaign", href: "/contact" } },
  { k: "artists", name: "Artists" },
  { k: "people", name: "People", cta: { label: "Book a session", href: "/book" } },
  { k: "art", name: "Art" },
];

export const ROOMS: Record<Exclude<LensKey, "all">, Room[]> = {
  editorial: [{ k: "editorial", name: "Editorial", cats: ["editorial"] }],
  brands: [
    { k: "campaigns", name: "Brand Campaigns", cats: ["campaigns"] },
    { k: "product", name: "Product Stills", cats: ["product-stills"], gallery: true },
    { k: "coverart", name: "Cover Art", cats: ["coverart"], gallery: true },
    { k: "auto", name: "Automotive", cats: ["automotive"], gallery: true },
  ],
  artists: [
    { k: "presskit", name: "Artist Press Kit", cats: ["artist-presskit"] },
    { k: "events", name: "Event Coverage", cats: ["events"], gallery: true },
  ],
  people: [
    { k: "portraits", name: "Portraits", cats: ["portraits"] },
    { k: "headshots", name: "Headshots", cats: ["headshots"], gallery: true },
    { k: "graduation", name: "Graduation", cats: ["graduation"], gallery: true },
    { k: "weddings", name: "Weddings", cats: ["weddings"], gallery: true },
    { k: "digitals", name: "Studio Digitals", cats: ["studio-digitals"] },
  ],
  art: [
    { k: "chroma", name: "Chroma", cats: ["chroma"] },
    { k: "mixed", name: "Mixed Media", cats: ["mixed-media"] },
    { k: "places", name: "Places", cats: ["places"], gallery: true },
  ],
};

type Filed = { lens: LensKey; also?: LensKey };
const FILED = FILING as Record<string, Filed>;

/** The lens a category's room sits in: the fallback for a project lenses.json does not know yet (new from admin). */
const lensOfCat = (cat: string): Exclude<LensKey, "all"> | undefined =>
  (Object.keys(ROOMS) as Exclude<LensKey, "all">[]).find((k) => ROOMS[k].some((r) => r.cats.includes(cat)));

/** A project's lens and second lens, from lenses.json, else from its first category that has a room. */
export function filing(slug: string, cats: string[]): Filed {
  const f = FILED[slug];
  if (f) return f;
  for (const c of cats) {
    const l = lensOfCat(c);
    if (l) return { lens: l };
  }
  return { lens: "editorial" };
}

/** How a project shows under a lens: 0 its own lens, 1 its second lens (dimmed, after), null not at all. */
export function inLens(slug: string, cats: string[], k: LensKey): 0 | 1 | null {
  if (k === "all") return 0;
  const f = filing(slug, cats);
  return f.lens === k ? 0 : f.also === k ? 1 : null;
}

/** The room a project sits in under a lens: the room of its category, else the lens's first room. */
export function roomOf(cats: string[], k: Exclude<LensKey, "all">): Room {
  const rs = ROOMS[k];
  return rs.find((r) => r.cats.some((c) => cats.includes(c))) ?? rs[0];
}

/** The lens and room a category opens in, for `?d=<slug>`. */
export function roomForCat(cat: string): { lens: Exclude<LensKey, "all">; room: Room } | null {
  const lens = lensOfCat(cat);
  if (!lens) return null;
  return { lens, room: ROOMS[lens].find((r) => r.cats.includes(cat))! };
}
