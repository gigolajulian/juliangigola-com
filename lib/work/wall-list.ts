import { ROOMS, inLens, roomOf, type LensKey, type Room } from "@/lib/work/lenses";

/* The Wall's list logic, apart from React so a test can read it. A project is its slug and the category slugs it sits in. */
type L = Exclude<LensKey, "all">;
type Item = { slug: string };

/** The chip label a room filters by: its category's chip, else its own name. */
export const roomLabel = (r: Room, chip: Record<string, string>) => chip[r.cats[0]] ?? r.name;

/** The room a chip label names under a lens. */
export const roomByLabel = (lens: LensKey, label: string, chip: Record<string, string>): Room | null =>
  lens === "all" ? null : (ROOMS[lens].find((r) => roomLabel(r, chip) === label) ?? null);

/** What a lens (and a room under it) shows: the lens's own projects first, then the ones it only also shows, in live order each. */
export function wallList<T extends Item>(work: T[], cats: (p: T) => string[], lens: LensKey, room: Room | null): T[] {
  if (lens === "all") return work;
  const rows = work
    .map((p) => ({ p, c: cats(p), t: inLens(p.slug, cats(p), lens as L) }))
    .filter((x) => x.t !== null && (!room || roomOf(x.c, lens as L) === room));
  return [...rows.filter((x) => x.t === 0), ...rows.filter((x) => x.t === 1)].map((x) => x.p);
}

/** Primary counts only: a project counts once, under its own lens. */
export function lensCounts<T extends Item>(work: T[], cats: (p: T) => string[]): Record<LensKey, number> {
  const n: Record<LensKey, number> = { all: work.length, editorial: 0, brands: 0, artists: 0, people: 0, art: 0 };
  for (const p of work) for (const k of Object.keys(ROOMS) as L[]) if (inLens(p.slug, cats(p), k) === 0) n[k]++;
  return n;
}
