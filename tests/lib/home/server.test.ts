import { describe, expect, it } from "vitest";
import { COMM_HOME, COMM_KEYS, COVER_KEYS, COVER_PRESS, FILM_DRESS, FILM_PICKS, GALLERY_KEYS, HERO_KEYS, HERO_KEYS_DARK } from "@/lib/home/data";
import { getProject } from "@/lib/work/work";
import { existsSync } from "node:fs";
import { HOME_DATA } from "@/lib/home/server";

/* The v4 home picks its photos, covers and films by hand-kept keys. A renamed project or film
   fails quietly (a fallback ratio, a film with no poster), so the keys are checked against the content here. */
describe("v4 home picks", () => {
  it("every hero, gallery and Commissions key is a frame of its project", () => {
    const lost = [...HERO_KEYS, ...HERO_KEYS_DARK, ...GALLERY_KEYS.map(([k]) => k), ...COMM_KEYS, ...COMM_HOME].filter((k) => {
      const [slug, n] = k.split("/");
      return !getProject(slug)?.images.some((x) => x.src === `/work/${slug}/${n}.jpg`);
    });
    expect(lost).toEqual([]);
  });

  it("every film has a poster", () => {
    expect(HOME_DATA.films.filter((f) => !f.poster).map((f) => f.title)).toEqual([]);
  });

  it("every dressed film is one of the picks", () => {
    const picks: string[] = FILM_PICKS.map(([title]) => title);
    expect(Object.keys(FILM_DRESS).filter((t) => !picks.includes(t))).toEqual([]);
  });

  it("every cover has a pressing color", () => {
    expect(COVER_KEYS.filter((k) => !COVER_PRESS[k])).toEqual([]);
  });

  it("every session on the home has two more frames after its main photo", () => {
    expect(Object.entries(HOME_DATA.samples).filter(([, v]) => v.length !== 2).map(([k]) => k)).toEqual([]);
    expect(Object.values(HOME_DATA.samples).flat().filter((src) => !existsSync(`public${src}`))).toEqual([]);
  });

  it("spec work is labeled on the wall and in the gallery", () => {
    for (const wall of [HOME_DATA.hero, HOME_DATA.heroDark]) expect(wall.filter((f) => f.meta.includes("spec")).map((f) => f.slug)).toEqual(["oakley-x-nike"]);
    expect(HOME_DATA.gallery.filter((f) => f.title.includes("spec")).map((f) => f.slug)).toEqual(["diesel"]);
  });
});
