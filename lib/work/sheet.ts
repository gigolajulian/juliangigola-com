import type { Frame } from "@/lib/work/work-types";

/** One row of the project contact sheet. `grid` rows sit on the page's three columns (a horizontal
    alone, or three verticals, or a short last row); `just` rows are a flex line of two or three
    frames of mixed shape, each at its own ratio so they share one height. */
export type SheetRow = { frames: Frame[]; kind: "grid" | "just" };

const wide = (f: Frame) => f.width > f.height;

/** Packs the sheet into rows without ever reordering: `rows.flatMap(r => r.frames)` is the input.
    A horizontal is a row of its own; verticals go three to a row, and the one or two left over
    pair up (`[v v]`) or join a horizontal (`[v H]`, `[H v]`, `[v H v]`) instead of sitting alone.
    When the credits fit in the last row's empty cells (`creditsFit`), or the set has no horizontal
    to join, the tail keeps a short grid row and `hole` names the free cells (1-based row and column). */
export function sheetRows(frames: Frame[], creditsFit: boolean) {
  const rows: SheetRow[] = [];
  const keepHole = creditsFit || !frames.some(wide);
  let hole: { row: number; col: number; span: number } | null = null;
  let carry: Frame[] = []; // verticals waiting to join the next horizontal
  const threes = (run: Frame[]) => {
    for (let k = 0; k + 3 <= run.length; k += 3) rows.push({ frames: run.slice(k, k + 3), kind: "grid" });
  };
  for (let i = 0; i < frames.length; ) {
    if (wide(frames[i])) {
      rows.push({ frames: [...carry, frames[i]], kind: carry.length ? "just" : "grid" });
      carry = [];
      i++;
      continue;
    }
    let j = i;
    while (j < frames.length && !wide(frames[j])) j++;
    const run = frames.slice(i, j);
    const r = run.length % 3;
    const full = run.length - r;
    const tail = j === frames.length;
    if (!tail) {
      threes(run.slice(0, full));
      if (r === 2) rows.push({ frames: run.slice(full), kind: "just" });
      else if (r === 1) carry = run.slice(full);
    } else if (r === 0) {
      threes(run);
    } else if (keepHole || (r === 1 && !rows.length)) {
      // the second test guards a tail with no horizontal before it (cannot happen once keepHole is false)
      threes(run.slice(0, full));
      rows.push({ frames: run.slice(full), kind: "grid" });
      hole = { row: rows.length, col: r + 1, span: 3 - r };
    } else if (r === 2) {
      threes(run.slice(0, full));
      rows.push({ frames: run.slice(full), kind: "just" });
    } else {
      const prev = rows[rows.length - 1];
      rows[rows.length - 1] = { frames: [...prev.frames, run[0]], kind: "just" };
      threes(run.slice(1));
    }
    i = j;
  }
  return { rows, hole };
}
