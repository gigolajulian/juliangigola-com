import type { Frame } from "@/lib/work/work-types";

/* The horizontal photo a project page opens on (lib/flags/pjopen.ts), Julian's picks, 2026-12-22. Its own setting, so
   the set's order and its cover on /portfolio, the share card and the Next band stay as they are.
   `at` is the point the crop keeps, as an object-position: a phone and an upright iPad cut the sides, a very wide screen
   cuts the top and foot. A project with no entry here opens as it always has. */
export const OPENERS: Readonly<Record<string, { frame: string; at: string }>> = {
  diesel: { frame: "03", at: "30% 50%" },
  valgur: { frame: "06", at: "50% 25%" },
  noct: { frame: "03", at: "52% 35%" },
  "industrial-zone": { frame: "07", at: "50% 30%" },
  nova: { frame: "02", at: "62% 20%" },
  hua: { frame: "11", at: "50% 45%" },
  laced: { frame: "06", at: "54% 18%" },
  nabu: { frame: "11", at: "74% 30%" },
};

/** The project's frames with its opener first and the frame it replaces in the opener's place, so every spread keeps its
    shape and no frame is dropped or shown twice. Null when the project has no opener, or it is no longer in the set or no
    longer horizontal: the page then opens as it always has. */
export function openOn(slug: string, frames: Frame[]): { frames: Frame[]; at: string } | null {
  const pick = OPENERS[slug];
  const i = pick ? frames.findIndex((f) => f.src.endsWith(`/${pick.frame}.jpg`)) : -1;
  if (i < 0 || frames[i].width <= frames[i].height) return null;
  const out = [...frames];
  [out[0], out[i]] = [out[i], out[0]];
  return { frames: out, at: pick.at };
}

/* Inter Tight 900 advances, in hundredths of an em (lib/og-fonts/InterTight-900.ttf). */
const W: Record<string, number> = {};
for (const [w, chars] of [
  [18, " "],
  [27, "Iijl"],
  [35, ".:;'"],
  [38, "ft,/’"],
  [41, "r"],
  [45, "-1"],
  [56, "FJLs"],
  [58, "acekvxyz7"],
  [62, "bdghnopquø2"],
  [64, "BEPRS35"],
  [67, "TZ&4689"],
  [71, "DKNU0"],
  [76, "ACGHOQVXYØ"],
  [88, "wæ"],
  [104, "Æ"],
  [92, "Mm"],
  [107, "W"],
] as const)
  for (const c of chars) W[c] = w;

/** How wide a title runs on one line, in em, at the site's -0.05em tracking. The page sizes the title with it (ds.css),
    so it is fitted in the server's markup and never moves once the page is up. */
export const titleEm = (name: string): number => +[...name].reduce((s, c) => s + (W[c] ?? 70) / 100 - 0.05, 0).toFixed(2);
