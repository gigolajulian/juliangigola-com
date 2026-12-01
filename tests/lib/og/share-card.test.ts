import { describe, expect, it } from "vitest";
import { CARD_SIZE, pickFrames } from "@/lib/og/card";
import type { Frame } from "@/lib/work/work-types";

/* Which frames a link card shows: a landscape cover alone, else the cover
   and two portraits beside it, or the cover alone when two are not there. */

const f = (src: string, w: number, h: number) => ({ src, width: w, height: h, alt: "", color: "#000" }) as Frame;
const tall = (n: string) => f(n, 2, 3);
const wide = (n: string) => f(n, 3, 2);

describe("pickFrames", () => {
  const srcs = (fs: Frame[]) => fs.map((x) => x.src);
  it("is empty for an empty pool and a landscape cover runs alone", () => {
    expect(pickFrames([])).toEqual([]);
    expect(srcs(pickFrames([wide("a"), tall("b"), tall("c")]))).toEqual(["a"]);
  });
  it("puts the next two portraits beside a portrait cover", () => {
    expect(srcs(pickFrames([tall("a"), wide("b"), tall("c"), tall("d"), tall("e")]))).toEqual(["a", "c", "d"]);
  });
  it("fills from the spare pool, never repeating a frame", () => {
    expect(srcs(pickFrames([tall("a"), tall("b")], [tall("a"), tall("b"), wide("x"), tall("s")]))).toEqual(["a", "b", "s"]);
  });
  it("shows the cover alone when two portraits are not there", () => {
    expect(srcs(pickFrames([tall("a"), tall("b"), wide("c")]))).toEqual(["a"]);
  });
  it("draws at the link card size", () => {
    expect(CARD_SIZE).toEqual({ width: 1200, height: 630 });
  });
});
