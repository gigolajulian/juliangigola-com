import type { Ask } from "@/lib/leads/shoot-brief";

/* The planner's photographs (components/contact/plan-form.tsx): the wall, four to six a look, mixed so no two
   neighbours match, and the picture on each answer. Julian's own frames, by path; `r` is height over width. */
export type Look = "Chroma" | "Night" | "White studio" | "Gray studio" | "Daylight";
export const LOOKS: Look[] = ["Chroma", "Night", "White studio", "Gray studio", "Daylight"];
const w = (p: string) => `/work/${p}.jpg`;
const row = (look: Look, p: string, r: number) => ({ look, src: w(p), r });
export const WALL = [
  row("Gray studio", "fleece/05", 1.25),
  row("Chroma", "celestis/cover", 1.333),
  row("White studio", "azure-bloom/08", 1.25),
  row("Night", "valgur/02", 1.333),
  row("Daylight", "gilt/03", 1.333),
  row("Chroma", "liminal/cover", 1.25),
  row("Gray studio", "sonder/01", 1.25),
  row("Night", "vigil/05", 1.333),
  row("Daylight", "lost-relic/cover", 1.333),
  row("White studio", "sian/01", 1.333),
  row("Chroma", "mirage/16", 1.25),
  row("Gray studio", "i-wanna-be-a-human/01", 1.25),
  row("Night", "noct/01", 1.333),
  row("Daylight", "fauxtopia/cover", 1.333),
  row("Gray studio", "nyx/06", 1.333),
  row("Chroma", "hua/16", 1.333),
  row("White studio", "abril/03", 1.333),
  row("Night", "astral-allure/04", 1.25),
  row("Daylight", "urban-reverie/cover", 1.25),
  row("Chroma", "vendetta/cover", 1.25),
  row("White studio", "void/07", 1.333),
  row("Gray studio", "threshold/cover", 1.333),
  row("Night", "ghostlight/cover", 1.333),
  row("Chroma", "paranoia/cover", 1.25),
];

/* More of each look, for the photos that take a leaving one's place. From looks.json's own sorting, people only. */
const MORE: Record<Look, string> = {
  Chroma:
    "liminal/02 mirage/03 vendetta/03 paranoia/02 celestis/02 hua/05 entangled/cover frostbite/02 liquid-metal-dreams/05 lightbeam/03 oakley-x-nike/cover cyber1a/cover channel-orange/cover solace/cover lustro/03 coral-synthmorph/06 frostbite/05 lustro/08 solace/03",
  Night:
    "valgur/04 vigil/01 noct/05 astral-allure/06 ghostlight/02 nova/cover-06 aesc/cover-03 purgatory/04 stratus-lookbook-vol-1/cover steampunk-files-001/cover echo-void/cover vesper/cover luna/cover noct/02 nova/04 revelo/06 echo-void/03 luna/02 stratus-lookbook-vol-1/02",
  "White studio":
    "azure-bloom/cover sian/04 abril/04 void/02 lithe/cover decoy/cover opal/03 solitude/cover serif/cover crave/cover mya/05 wrapped-up/02 ukiyosunknown/cover azure-bloom/09 lithe/02 serif/03 crave/03 mya/cover ukiyosunknown/02",
  "Gray studio":
    "fleece/03 sonder/02 i-wanna-be-a-human/04 nyx/02 threshold/03 aegis/01 byte-me/cover dark-matter/cover totem/cover aether/02 iris/07 undisputed/04 i-wanna-be-a-human/cover light-play/cover poise/09 aegis/03 dark-matter/02 aether/cover fleece/01",
  Daylight:
    "gilt/02 lost-relic/02 fauxtopia/03 urban-reverie/02 sols/cover jubo/03 nabu/17 wired-magazine/cover retro-reverie-vol-01/cover retro-reverie-vol-02/01 sago/cover the-den-talkshow/cover sols/02 jubo/02 nabu/59 wired-magazine/03 retro-reverie-vol-01/02 retro-reverie-vol-02/07 the-den-talkshow/03",
};
const LOOK_OF = new Map<string, Look>([
  ...WALL.map((f) => [f.src, f.look] as const),
  ...LOOKS.flatMap((l) => MORE[l].split(" ").map((p) => [w(p), l] as const)),
]);
export const lookOf = (src: string) => LOOK_OF.get(src);
/** Every photo the wall can show. */
export const POOL = [...LOOK_OF.keys()];
export const FIRST_WALL = WALL.map((f) => f.src);
/** How many photos change on one pick. */
const PER = 10;
const project = (src: string) => src.slice(0, src.lastIndexOf("/"));

/** The wall after a pick: the photos nearest it (`near`, its place) that are in none of the picked looks give way to photos
 *  that are, the same shoot's first. A pick never moves. With no picks left the first wall comes back.
 *  `order` is the places that changed, nearest first. */
export function follow(wall: string[], picks: string[], near: number): { wall: string[]; order: number[] } {
  const mine = picks.filter((p) => LOOK_OF.has(p));
  const looks = [...new Set([...mine].reverse().map((p) => LOOK_OF.get(p)!))];
  const shoots = new Set(mine.map(project));
  const used = new Set([...wall, ...mine]);
  const next = looks.map((l) => {
    const free = POOL.filter((p) => LOOK_OF.get(p) === l && !used.has(p));
    return [...free.filter((p) => shoots.has(project(p))), ...free.filter((p) => !shoots.has(project(p)))];
  });
  const leaving = wall
    .map((_, i) => i)
    .filter((i) => !mine.includes(wall[i]) && (looks.length ? !looks.includes(LOOK_OF.get(wall[i])!) : wall[i] !== FIRST_WALL[i]))
    .sort((a, b) => Math.abs(a - near) - Math.abs(b - near) || a - b);
  if (!looks.length) return { wall: wall.map((p, i) => (leaving.includes(i) ? FIRST_WALL[i] : p)), order: leaving };
  const out = [...wall];
  const order: number[] = [];
  for (const i of leaving.slice(0, PER)) {
    const bags = next.filter((b) => b.length);
    if (!bags.length) break;
    // the looks take turns, the latest pick's first
    out[i] = bags[order.length % bags.length].shift()!;
    order.push(i);
  }
  return { wall: out, order };
}

/** The wall a set of picks would have made, for a page that comes back with them. */
export const wallFor = (picks: string[]): string[] => {
  // a pick from the second row of photos takes the place of one that is not picked
  const start = [...FIRST_WALL];
  for (const p of picks.filter((x) => LOOK_OF.has(x) && !start.includes(x))) start[start.findIndex((x) => !picks.includes(x))] = p;
  return picks.reduce((wall, p) => follow(wall, picks, Math.max(0, wall.indexOf(p))).wall, start);
};

/** The picture on an answer; an answer with none is set in type. */
const SHOTS: Partial<Record<Ask, Record<string, string>>> = {
  session: {
    Portraits: w("gilt/03"),
    Headshots: w("headshots/06"),
    Graduation: w("graduation/cover"),
    "Studio digitals": w("sian/01"),
    Weddings: w("weddings/02"),
  },
  place: {
    "My studio, San Jose": w("sonder/01"),
    Outdoors: w("lost-relic/cover"),
    "In the city": w("noct/01"),
    "City hall": w("weddings/03"),
  },
  wear: {
    "Clean and simple": w("abril/03"),
    "All black": w("i-wanna-be-a-human/01"),
    "Texture and fur": w("fleece/05"),
    Costume: w("valgur/02"),
  },
};
export const shotFor = (k: Ask, answer: string, session?: string): string | undefined =>
  // the sea and a sword are not a wedding's outdoors
  k === "place" && session === "Weddings" && answer === "Outdoors" ? undefined : SHOTS[k]?.[answer];
