import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import LOOKS_BY_EYE from "@/lib/leads/looks.json";
import { FIRST_WALL, POOL, follow, wallFor } from "@/lib/leads/plan-frames";
import { SAY } from "@/components/contact/plan-words";
import { ASKS, WEDDING_PLACES, type Ask } from "@/lib/leads/shoot-brief";

const GILT = "/work/gilt/03.jpg"; // Daylight
const VALGUR = "/work/valgur/02.jpg"; // Night
const at = (src: string) => FIRST_WALL.indexOf(src);

describe("the planner's wall", () => {
  it("every photo exists, once, and none is filed under another look on the site", () => {
    expect(new Set(POOL).size).toBe(24 + 5 * 19);
    for (const src of POOL) expect(existsSync(`public${src}`), src).toBe(true);
    const day = follow(FIRST_WALL, [GILT], at(GILT));
    for (const i of day.order) expect((LOOKS_BY_EYE as Record<string, string>)[day.wall[i]] ?? "Daylight").toBe("Daylight");
  });

  it("a pick stays put, the nearest ones that don't match change, its own shoot comes first", () => {
    const { wall, order } = follow(FIRST_WALL, [VALGUR], at(VALGUR));
    expect(wall[at(VALGUR)]).toBe(VALGUR);
    expect(order).toHaveLength(10);
    expect(Math.abs(order[0] - at(VALGUR))).toBe(1);
    expect(wall[order[0]]).toMatch(/^\/work\/valgur\//);
    expect(new Set(wall).size).toBe(wall.length);
  });

  it("two looks share the places, and with no picks left the first wall is back", () => {
    const one = follow(FIRST_WALL, [VALGUR], at(VALGUR)).wall;
    const day = "/work/fauxtopia/cover.jpg"; // Daylight, still on the wall
    const two = follow(one, [VALGUR, day], one.indexOf(day));
    expect(two.wall).toEqual(expect.arrayContaining([VALGUR, day]));
    const looks = new Set(two.wall.map((p) => (LOOKS_BY_EYE as Record<string, string>)[p]).filter(Boolean));
    expect([...looks].sort()).toEqual(["Daylight", "Night"]);
    expect(follow(two.wall, [], 0).wall).toEqual(FIRST_WALL);
  });

  it("a page that comes back shows every pick it had", () => {
    const picks = [VALGUR, "/work/sago/cover.jpg", "/work/totem/cover.jpg"];
    const wall = wallFor(picks);
    expect(wall).toEqual(expect.arrayContaining(picks));
    expect(new Set(wall).size).toBe(FIRST_WALL.length);
  });

  it("every answer has its words in the sentence", () => {
    for (const k of Object.keys(ASKS) as Ask[]) for (const o of ASKS[k].options) expect(SAY[k].as[o], `${k}: ${o}`).toBeTruthy();
    for (const o of WEDDING_PLACES) expect(SAY.place.as[o]).toBeTruthy();
  });
});
