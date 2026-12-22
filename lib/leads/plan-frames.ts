import type { Ask } from "@/lib/leads/shoot-brief";

/* The planner's photographs (components/contact/plan-form.tsx): the wall, two or three a project's look, mixed so no two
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
