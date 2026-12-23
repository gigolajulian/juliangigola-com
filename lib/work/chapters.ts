/* Where the film room's line of time is cut (components/portfolio/film-room.tsx), in seconds. Keys 1 to 9 jump to a cut.
   The reel's and Ladera's are from Julian's own masters, Iranian Americans' are the film's own chapters on YouTube. A film
   without marks of its own is cut at its quarters. */

/** `dur`: the length shown until the player reports its own. `cc`: the player has captions to turn on. `marks` start at 0. */
export type FilmChapters = { dur: number; cc?: boolean; marks: number[] };

const quarters = (dur: number): FilmChapters => ({ dur, marks: [0, 1, 2, 3].map((q) => (dur / 4) * q) });

/** By film id (content/site.json, and "reel"). */
export const CHAPTERS: Record<string, FilmChapters> = {
  reel: { dur: 64, marks: [0, 7.4, 11.95, 15.83, 25.29, 33.91, 40.29, 52.25, 56.41] },
  "vimeo-895734192": { dur: 56, marks: [0, 10.64, 17.84, 33.96, 37.04, 39.68] },
  "youtube-lmR6-qjutn0": quarters(170),
  "youtube-E7N7HDnQjfI": quarters(182),
  "youtube-9QGO20Jgz7s": quarters(267),
  "youtube-ym7xEK50OT0": { ...quarters(263), cc: true },
  "youtube-pwzi7LKu-_I": quarters(61),
  "youtube-1e1fYalqTJs": quarters(67),
  "youtube-bqw03DYQavM": {
    dur: 3318,
    cc: true,
    marks: [0, 127, 227, 378, 533, 710, 809, 1006, 1175, 1302, 1415, 1679, 1868, 2086, 2315, 2531, 2758],
  },
};

/** The chapter playing at `t`. A seek can land a hair before its mark, so a mark counts from 0.3s early. */
export const chapterAt = (marks: number[], t: number) =>
  Math.max(
    0,
    marks.findLastIndex((at) => at <= t + 0.3),
  );

/** How much of chapter `i` has played, 0 to 1. */
export const chapterDone = (marks: number[], i: number, t: number, dur: number) => {
  const from = marks[i];
  const to = marks[i + 1] ?? dur;
  return to > from ? Math.max(0, Math.min(1, (t - from) / (to - from))) : 0;
};
