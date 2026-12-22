/* The film room's chapters (components/portfolio/film-room.tsx): where each starts in seconds, its name, and its still.
   The reel's and Ladera's cuts and stills are from Julian's own masters. A YouTube film without marks of its own is cut at its
   quarters, where YouTube keeps a full-size frame (maxres1 to 3); a chapter without a still shows its name alone.
   The names are drafts for Julian to approve, except Iranian Americans: those are the film's own chapters on YouTube. */

export type Chapter = { at: number; name: string; still?: string };
/** `dur`: the length shown until the player reports its own. `cc`: the player has captions to turn on. */
export type FilmChapters = { dur: number; cc?: boolean; list: Chapter[] };

const own = (film: string, marks: [at: number, name: string][]): Chapter[] =>
  marks.map(([at, name], i) => ({ at, name, still: `/films/stills/${film}-${i + 1}.jpg` }));
const frame = (videoId: string, n: 1 | 2 | 3) => `https://i.ytimg.com/vi/${videoId}/maxres${n}.jpg`;
/** Four chapters at the quarters; the first takes the film's own poster. */
const quarters = (videoId: string, dur: number, names: [string, string, string, string]): FilmChapters => ({
  dur,
  list: names.map((name, i) => ({ at: (dur / 4) * i, name, still: i ? frame(videoId, i as 1 | 2 | 3) : undefined })),
});

const IRANIAN = "bqw03DYQavM";

/** By film id (content/site.json, and "reel"). A chapter list always starts at 0. */
export const CHAPTERS: Record<string, FilmChapters> = {
  reel: {
    dur: 64,
    list: own("reel", [
      [0, "The bay"],
      [7.4, "Red room"],
      [11.95, "The jacket"],
      [15.83, "The corner"],
      [25.29, "The skyline"],
      [33.91, "Night walk"],
      [40.29, "The catch"],
      [52.25, "Lasers"],
      [56.41, "The blade"],
    ]),
  },
  "vimeo-895734192": {
    dur: 56,
    list: own("ladera", [
      [0, "The pile"],
      [10.64, "Pecans"],
      [17.84, "The mix"],
      [33.96, "Clusters"],
      [37.04, "The line"],
      [39.68, "On the shelf"],
    ]),
  },
  "youtube-lmR6-qjutn0": quarters("lmR6-qjutn0", 170, ["Opening", "The skyline", "The bridge", "Close up"]),
  "youtube-E7N7HDnQjfI": quarters("E7N7HDnQjfI", 182, ["Opening", "The rings", "The light box", "Shadow"]),
  "youtube-9QGO20Jgz7s": quarters("9QGO20Jgz7s", 267, ["Redwoods", "Profile", "Purple room", "Close up"]),
  "youtube-ym7xEK50OT0": { ...quarters("ym7xEK50OT0", 263, ["Opening", "Interview 1", "Interview 2", "Interview 3"]), cc: true },
  "youtube-pwzi7LKu-_I": quarters("pwzi7LKu-_I", 61, ["Opening", "Red print", "Rooftop", "The city"]),
  "youtube-1e1fYalqTJs": quarters("1e1fYalqTJs", 67, ["Opening", "The turn", "The pair", "The blade"]),
  "youtube-bqw03DYQavM": {
    dur: 3318,
    cc: true,
    list: [
      { at: 0, name: "The roots of Iranian culture" },
      { at: 127, name: "US-Iran relations and history" },
      { at: 227, name: "Personal stories of migration" },
      { at: 378, name: "Career paths in technology" },
      { at: 533, name: "Advancements in medical care" },
      { at: 710, name: "Navigating political change" },
      { at: 809, name: "The impact of political tension", still: frame(IRANIAN, 1) },
      { at: 1006, name: "Pursuing education in the US" },
      { at: 1175, name: "Entrepreneurship and banking" },
      { at: 1302, name: "Service in law and justice" },
      { at: 1415, name: "Lessons from Silicon Valley", still: frame(IRANIAN, 2) },
      { at: 1679, name: "Leadership and social advocacy" },
      { at: 1868, name: "Community and cultural legacy" },
      { at: 2086, name: "Public service and the arts" },
      { at: 2315, name: "Filmmaking and storytelling", still: frame(IRANIAN, 3) },
      { at: 2531, name: "Science and healthcare growth" },
      { at: 2758, name: "The enduring immigrant story" },
    ],
  },
};

/** The chapter playing at `t`. A seek can land a hair before its mark, so a mark counts from 0.3s early. */
export const chapterAt = (list: Chapter[], t: number) =>
  Math.max(
    0,
    list.findLastIndex((c) => c.at <= t + 0.3),
  );

/** How much of chapter `i` has played, 0 to 1. */
export const chapterDone = (list: Chapter[], i: number, t: number, dur: number) => {
  const from = list[i].at;
  const to = list[i + 1]?.at ?? dur;
  return to > from ? Math.max(0, Math.min(1, (t - from) / (to - from))) : 0;
};
