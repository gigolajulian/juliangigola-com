/* Photos in rows of one height that fill the width, whole and in order (the client gallery's grid, off with `?gallerynine=0`). */

export type RowBox = { w: number; h: number; /** Room left after the last photo of a row held at its tallest. */ rest: number };

/** Width over height; a frame sent without its size counts as a portrait. */
const ratio = (f: { w?: number; h?: number }) => (f.w && f.h ? f.w / f.h : 2 / 3);

/**
 * A box for every photo. Of all the ways to break the list into rows, the one whose heights sit closest to `target`.
 * A row too short to fill the width stops at `target * cap` and leaves the rest empty, so no photo is blown up.
 */
export function rowBoxes(frames: { w?: number; h?: number }[], width: number, target: number, gap = 4, cap = 1.2): RowBox[] {
  const n = frames.length;
  const r = frames.map(ratio);
  const best = new Array<number>(n + 1).fill(Infinity);
  const next = new Array<number>(n).fill(n);
  best[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    let sum = 0;
    for (let j = i; j < n; j++) {
      sum += r[j];
      const h = (width - gap * (j - i)) / sum;
      const cost = ((h - target) / target) ** 2 + best[j + 1];
      if (cost < best[i]) {
        best[i] = cost;
        next[i] = j + 1;
      }
      if (h < target / 3) break; // only shorter from here
    }
  }
  const out: RowBox[] = [];
  for (let i = 0; i < n; i = next[i]) {
    const row = r.slice(i, next[i]);
    const gaps = gap * (row.length - 1);
    const sum = row.reduce((t, x) => t + x, 0);
    const h = Math.max(1, Math.min((width - gaps) / sum, target * cap));
    // Rounded down, so a row never comes out wider than its line and wraps.
    const ws = row.map((x) => Math.floor(h * x * 100) / 100);
    const rest = Math.max(0, Math.floor((width - gaps - ws.reduce((t, x) => t + x, 0)) * 100) / 100 - 0.02);
    ws.forEach((w, k) => out.push({ w, h, rest: k === ws.length - 1 ? rest : 0 }));
  }
  return out;
}
