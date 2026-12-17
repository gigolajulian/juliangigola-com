import type { CoverRelease } from "./cover-art-types";

/** The cover-art page's own order and its big (2x2) covers, picked by Julian 2026-12-17. The home keeps COVER_RELEASES' order.
 *  A release not listed goes to the end in its own order. The big ones alternate: the first on the left, the next on the right.
 *  The 4-column grid only ends on a full row with 2, 6, 10 or 14 big covers (n + 3k a multiple of 4 for 18 releases). */
export const COVER_PAGE_ORDER = [
  "jahannam",
  "the-description",
  "in-the-hoodie-on-your-sleeve",
  "est-modvs-in-rebvs",
  "the-river",
  "savage",
  "whole-summer",
  "took-time",
  "problem-child",
  "top-tier",
  "10-shots",
  "do-what-i-want",
  "your-way",
  "beamin",
  "pop-out",
  "faith-and-hustle",
  "rockstar",
  "tomorrow-aint-promised",
];
export const COVER_PAGE_BIG = ["the-river", "your-way"];

export function coverPageOrder(releases: CoverRelease[]): CoverRelease[] {
  const at = (r: CoverRelease) => {
    const i = COVER_PAGE_ORDER.indexOf(r.slug);
    return i < 0 ? COVER_PAGE_ORDER.length : i;
  };
  return [...releases].sort((a, b) => at(a) - at(b));
}
